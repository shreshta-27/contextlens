import { load } from "cheerio";
import { discover } from "./discovery.js";
import { findFilings, filingDocument } from "./filings.js";
import { rankDocuments, roleTerms, candidateScore } from "./ranking.js";
import { extract, terms } from "../../services/engine.js";
import { extractMetaDate } from "../core/freshness.js";
import { normalizeWarnings } from "../core/safety.js";
import { traverseCitations } from "../core/multihop.js";
import { publicUrl, retrieve, RetrievalError } from "./transport.js";
import { readerFor, scope, checkAccess } from "./access.js";

const compact = (s) => (s || "").replace(/\s+/g, " ").trim();

function detectLoginWall($) {
  const visiblePasswords = $('input[type="password"]').filter((_, el) => {
    const node = $(el);
    if (node.closest('[hidden],[aria-hidden="true"]').length) return false;
    const style = node.closest("[style]").attr("style") || "";
    return !/display\s*:\s*none|visibility\s*:\s*hidden/i.test(style);
  });
  return (
    visiblePasswords.length > 0 ||
    /^(sign in|log in|login) (to|for) /i.test(
      compact($("h1").first().text()) + " ",
    ) ||
    /^(sign in|log in) to continue[.!]?$/i.test(compact($("body").text()))
  );
}

function parseDocument(page) {
  if (page.type === "application/json") {
    const filing = filingDocument(page);
    if (filing) return filing;
    throw new RetrievalError(
      "Provide a page URL, not a JSON API.",
      "unsupported",
    );
  }
  const $ = load(page.type === "text/plain" ? "<pre></pre>" : page.body);
  if (page.type === "text/plain") $("pre").text(page.body);
  if (detectLoginWall($)) {
    throw new RetrievalError(
      "Sign-in required. Choose an authorized account or a public page.",
      "login_required",
    );
  }

  const title =
    compact($("title").first().text() || $("h1").first().text()).slice(
      0,
      160,
    ) || new URL(page.url).hostname;
  const date = extractMetaDate($);

  const warnings = [];
  if (page.incomplete) {
    warnings.push({
      code: "partial",
      detail: "Some browser resources were unavailable.",
    });
  }

  const doc = extract(
    { id: page.url, title, date, rendered: !!page.rendered },
    $,
    warnings,
  );
  if (
    !doc.slices.length ||
    /^(?:loading(?: (?:replies|posts|comments|content|results))?|please wait)[. …]*$/i.test(
      compact(doc.slices.map((s) => s.content).join(" ")),
    )
  ) {
    throw new RetrievalError(
      "No readable content. The page may require JavaScript or sign-in.",
      "unsupported",
    );
  }
  return doc;
}

function links(page) {
  if (page.type === "application/json") {
    let result;
    try {
      result = JSON.parse(page.body);
    } catch {
      throw new RetrievalError("Invalid search response.", "unsupported");
    }
    const rows = Array.isArray(result)
      ? result
      : (result?.results ??
        result?.items ??
        result?.links ??
        result?.hits ??
        result?.data?.results);
    if (!Array.isArray(rows)) {
      throw new RetrievalError(
        "Expected a JSON list of results.",
        "unsupported",
      );
    }
    return rows
      .slice(0, 100)
      .map((r) =>
        typeof r === "string"
          ? [r, r]
          : [
              r?.url ?? r?.href ?? r?.link,
              [r?.title, r?.snippet, r?.description].filter(Boolean).join(" "),
            ],
      );
  }
  const $ = load(page.type === "text/plain" ? "<pre></pre>" : page.body);
  if (page.type === "text/plain") $("pre").text(page.body);
  if (detectLoginWall($)) {
    throw new RetrievalError(
      "Sign-in required. Choose an authorized account or a public page.",
      "login_required",
    );
  }
  return $("a[href]")
    .slice(0, 200)
    .toArray()
    .map((el) => [$(el).attr("href"), compact($(el).text())]);
}

export function createLiveReader(fetchPage = retrieve, clock = Date.now) {
  const cache = new Map();

  function forget(key) {
    clearTimeout(cache.get(key)?.timer);
    cache.delete(key);
  }

  function remember(doc, options) {
    const key = scope(options) + ":" + doc.id;
    const ttl = options.account ? 120000 : 300000;
    forget(key);
    const timer = setTimeout(() => forget(key), ttl).unref();
    cache.set(key, { doc, expires: clock() + ttl, timer });
    while (cache.size > 40) forget(cache.keys().next().value);
    return doc;
  }

  function cached(url, options = {}) {
    checkAccess(url, options.account);
    const key = scope(options) + ":" + url;
    const entry = cache.get(key);
    if (entry?.expires > clock()) return entry.doc;
    forget(key);
  }

  async function inspect(url, options = {}) {
    const prev = cached(url, options);
    if (prev) return prev;
    const read = await readerFor(
      url,
      options,
      fetchPage,
      AbortSignal.timeout(16500),
    );
    let doc;
    try {
      doc = parseDocument(await read(publicUrl(url).href));
    } catch (error) {
      if (error.code !== "login_required") throw error;
      return {
        id: url,
        date: null,
        slices: [],
        fullTokens: 0,
        warnings: normalizeWarnings([
          {
            code: "login_required",
            detail: "The requested evidence requires an authorized session.",
          },
        ]),
      };
    }
    return remember({ ...doc, id: url }, options);
  }

  async function find(options) {
    const { source, query } = options;
    const deadline = AbortSignal.timeout(16000);
    const words = [...new Set(terms(query))];
    const intent = roleTerms(options.role);

    const ranked = (docs) => {
      const rows = rankDocuments(docs, options, clock());
      const selected = rows.filter(
        (row) =>
          source ||
          row.matches >= Math.min(4, Math.ceil(words.length * 0.6)) ||
          query.startsWith("http") ||
          row.doc.id.startsWith("https://data.sec.gov/"),
      );
      if (!selected.length && words.length > 3) {
        for (const row of rows) {
          if (
            row.matches >= 2 &&
            candidateScore(row.doc.title, row.doc.id, words, []) >= 4
          ) {
            selected.push(row);
            if (selected.length === 3) break;
          }
        }
      }
      if (!selected.length && rows.length && !source && words.length > 0) {
        for (const row of rows.slice(0, 3)) {
          if (row.matches >= 1) selected.push(row);
        }
      }
      if (process.env.LENS_METRICS === "1") {
        console.info(
          "discovery",
          source ? "scoped" : "web",
          docs.length,
          rows.length,
          selected.length,
        );
      }
      return selected.map(({ doc, result }) => {
        remember(doc, options);
        return result;
      });
    };

    if (!source) {
      const [filingDocs, discovered] = await Promise.all([
        findFilings(query, fetchPage, AbortSignal.any([deadline, AbortSignal.timeout(5000)])).catch(
          () => [],
        ),
        discover(options, fetchPage, deadline).catch((err) => {
          return { error: err };
        }),
      ]);
      const queue = Array.isArray(discovered) ? discovered : [];
      const docs = [...filingDocs];
      if (!queue.length && !docs.length && discovered?.error) {
        throw discovered.error;
      }
      const visited = new Set(queue);
      async function visit() {
        while (queue.length && !deadline.aborted) {
          const url = queue.shift();
          try {
            const prior = cached(url, options);
            if (prior) {
              docs.push(prior);
              continue;
            }
            const read = await readerFor(url, options, fetchPage, deadline);
            const page = await read(url);
            if (!deadline.aborted) docs.push(parseDocument(page));
          } catch (error) {
            if (!(error instanceof RetrievalError)) throw error;
          }
        }
      }
      await Promise.all(Array.from({ length: 3 }, visit));
      void visited;
      return ranked(docs);
    }

    const endpoint = publicUrl(source.search_url || source.page_url);
    if (source.search_url) endpoint.searchParams.set("q", query);
    const read = await readerFor(endpoint.href, options, fetchPage, deadline);
    const page = await read(endpoint.href);
    const docs = [];
    const fetchedPages = [];
    const visited = new Set([page.url]);

    if (!source.search_url) {
      try {
        docs.push(parseDocument(page));
        fetchedPages.push(page);
      } catch (error) {
        if (!source.follow_links || error.code !== "unsupported") throw error;
      }
    }

    if (source.search_url || source.follow_links) {
      const origin = new URL(page.url).origin;
      const candidates = new Map();
      const external = new Map();
      for (const [href, label] of links(page)) {
        if (!href || typeof href !== "string" || href.startsWith("#")) continue;
        try {
          const next = publicUrl(href, page.url);
          if (
            next.href === page.url ||
            /\.(pdf|zip|png|jpe?g|svg|webp|css|js)$/i.test(next.pathname)
          ) {
            continue;
          }
          if (next.origin !== origin && (!source.search_url || options.account)) {
            continue;
          }
          const pool = next.origin === origin ? candidates : external;
          const weight = candidateScore(String(label), next.href, words, intent);
          const prev = pool.get(next.href);
          if (prev === undefined || weight > prev) {
            pool.set(next.href, weight);
          }
        } catch {
          continue;
        }
      }
      const queue = [...(candidates.size ? candidates : external)]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6);
      const errors = [];
      async function worker() {
        while (queue.length && !deadline.aborted) {
          const [url] = queue.shift();
          visited.add(url);
          try {
            const child = candidates.has(url)
              ? await read(url, origin)
              : await (
                  await readerFor(url, options, fetchPage, deadline)
                )(url);
            docs.push(parseDocument(child));
            fetchedPages.push(child);
          } catch (error) {
            errors.push(error);
          }
        }
      }
      await Promise.all(Array.from({ length: 3 }, worker));

      // Bounded 1-hop same-origin citation traversal to catch amendment/recall/primary links.
      if (fetchedPages.length && !deadline.aborted) {
        const extra = await traverseCitations({
          seedPages: fetchedPages.slice(0, 2),
          visited,
          readPage: (url) => read(url, origin),
          parseDoc: parseDocument,
          queryWords: words,
          intentWords: intent,
          deadline: AbortSignal.any([deadline, AbortSignal.timeout(4000)]),
          sameOriginOnly: true,
          maxNew: 3,
        });
        docs.push(...extra);
      }

      if (!docs.length && errors.length) throw errors[0];
    }

    return ranked(docs);
  }

  return { find, inspect, cached };
}
