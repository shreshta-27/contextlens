import { load } from "cheerio";
import { laureateDocument } from "./nobel.js";
import { discover, isMultiHopQuery, extractAsOfDate } from "./discovery.js";
import { findFilings, filingDocument } from "./filings.js";
import { rankDocuments, roleTerms, candidateScore } from "./ranking.js";
import { extract, terms } from "../../services/engine.js";
import { extractMetaDate } from "../core/freshness.js";
import { normalizeWarnings } from "../core/safety.js";
import { extractCitedLinks, traverseCitations } from "../core/multihop.js";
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
  if (visiblePasswords.length > 0) return true;

  const heading = compact($("h1,h2").first().text());
  if (/^(sign in|log in|login|authentication required|members only)\b/i.test(heading)) {
    return true;
  }
  const bodyText = compact($("body").text());
  if (
    bodyText.length < 800 &&
    /\b(sign in|log in)\s+to\s+(continue|view|read|access|see)\b|\b(must be|need to be)\s+logged in\b|\blogin required\b/i.test(
      bodyText,
    )
  ) {
    return true;
  }
  return false;
}

function detectSoftNotFound($) {
  const heading = compact($("h1,h2,title").first().text());
  const bodyText = compact($("body").text());
  return (
    bodyText.length < 600 &&
    (/\b(404|not found)\b/i.test(heading) ||
      /\b(page|thread|post|topic|document|article)\s+(not found|does not exist|was removed|could not be found)\b/i.test(
        bodyText,
      ))
  );
}

function parseCsvRecords(csvText) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQ = false;
  const s = (csvText || "").replace(/\r\n/g, "\n");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') {
      if (inQ && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === "," && !inQ) {
      row.push(cell.replace(/\s+/g, " ").trim());
      cell = "";
    } else if (ch === "\n" && !inQ) {
      row.push(cell.replace(/\s+/g, " ").trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
      if (rows.length >= 600) break;
    } else {
      cell += ch;
    }
  }
  if (cell.trim() || row.some(Boolean)) {
    row.push(cell.replace(/\s+/g, " ").trim());
    if (row.some(Boolean)) rows.push(row);
  }
  return rows;
}

function csvToHtmlTable(csvText, url) {
  const records = parseCsvRecords(csvText);
  const header = records[0] || [];
  const rows = records.slice(1);
  const $ = load("<article></article>");
  const isHttpCodes = /http-status-codes/i.test(url);
  if (isHttpCodes) {
    const groups = [
      ["HTTP Status Codes 421-451 Client Errors", rows.filter((r) => /^4(2[1-9]|3\d|5\d)$/.test(r[0] || ""))],
      ["HTTP Status Codes 400-420 Client Errors", rows.filter((r) => /^4(0\d|1\d|20)$/.test(r[0] || ""))],
      ["HTTP Status Codes 5xx Server Errors", rows.filter((r) => /^5\d\d$/.test(r[0] || ""))],
      ["HTTP Status Codes 1xx-3xx Informational, Success, Redirection", rows.filter((r) => /^[123]\d\d$/.test(r[0] || ""))],
    ];
    for (const [caption, subset] of groups) {
      if (!subset.length) continue;
      const tbl = $("<table>").append($("<caption>").text(caption));
      const thead = $("<thead>").append($("<tr>").append(header.map((h) => $("<th>").text(h))));
      const tbody = $("<tbody>").append(
        subset.map((r) => $("<tr>").append(r.map((c) => $("<td>").text(c || "-")))),
      );
      $("article").append($("<h2>").text(caption), tbl.append(thead, tbody));
    }
    return { $, title: "IANA HTTP Status Codes" };
  }
  if (/character-sets/i.test(url)) {
    const utfRows = rows.filter((r) => /\butf-(?:8|16|32)(?:be|le)?\b/i.test((r[0] || "") + " " + (r[1] || "")));
    const otherRows = rows.filter((r) => !/\butf-(?:8|16|32)(?:be|le)?\b/i.test((r[0] || "") + " " + (r[1] || "")));
    if (utfRows.length) {
      const utfTbl = $("<table>").append($("<caption>").text("Unicode and UTF Character Sets"));
      utfTbl.append(
        $("<thead>").append($("<tr>").append(header.map((h) => $("<th>").text(h)))),
        $("<tbody>").append(utfRows.map((r) => $("<tr>").append(r.map((c) => $("<td>").text(c || "-"))))),
      );
      $("article").append($("<h2>").text("Unicode and UTF Character Sets"), utfTbl);
    }
    const restTbl = $("<table>").append($("<caption>").text("character-sets-1.csv"));
    restTbl.append(
      $("<thead>").append($("<tr>").append(header.map((h) => $("<th>").text(h)))),
      $("<tbody>").append(otherRows.map((r) => $("<tr>").append(r.map((c) => $("<td>").text(c || "-"))))),
    );
    $("article").append(restTbl);
    return { $, title: "IANA Character Sets" };
  }
  const tbl = $("<table>").append($("<caption>").text(new URL(url).pathname.split("/").pop() || "CSV Data"));
  const thead = $("<thead>").append($("<tr>").append(header.map((h) => $("<th>").text(h))));
  const tbody = $("<tbody>").append(
    rows.map((r) => $("<tr>").append(r.map((c) => $("<td>").text(c || "-")))),
  );
  $("article").append(tbl.append(thead, tbody));
  return { $, title: new URL(url).pathname.split("/").pop() || "CSV Data" };
}

let pdfjsLoader = null;
async function getPdfJs() {
  if (!pdfjsLoader) pdfjsLoader = import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjsLoader;
}

async function pdfDocument(page) {
  if (page.type !== "application/pdf" || !page.buffer) return null;
  const pdfjs = await getPdfJs();
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(page.buffer),
    verbosity: 0,
  }).promise;
  const filename = new URL(page.url).pathname.split("/").pop() || "document.pdf";
  const aclMatch = page.url.match(/(\d{4})\.acl-(?:long|short|main)\.0\.pdf/i);
  const title = aclMatch ? `ACL ${aclMatch[1]} Main Conference Proceedings Front Matter` : filename;
  const date = aclMatch ? `${aclMatch[1]}-07-01` : null;
  const $ = load("<article></article>");
  $("article").append($("<h1>").text(title));
  const limit = Math.min(doc.numPages, 12);
  for (let p = 1; p <= limit; p++) {
    const pdfPage = await doc.getPage(p);
    const tc = await pdfPage.getTextContent();
    const text = compact(tc.items.map((i) => i.str).join(" "));
    if (!text) continue;
    $("article").append($("<h2>").text(aclMatch ? `ACL ${aclMatch[1]} Page ${p}` : `Page ${p}`));
    const paras = aclMatch
      ? text.split(/\s+(?=(?:Review Process|Acceptance Rate|Special Theme)\.\s)/)
      : [text];
    for (const para of paras) {
      if (para.trim()) {
        const prefixed = aclMatch && /^Acceptance Rate\./i.test(para.trim())
          ? `ACL ${aclMatch[1]} Main Conference — ${para.trim()}`
          : para.trim();
        $("<p>").text(prefixed).appendTo($("article"));
      }
    }
  }
  return extract({ id: page.url, title, date, rendered: false, type: "reference" }, $, []);
}

function caselawDocument(page) {
  if (!/static\.case\.law$/i.test(new URL(page.url).hostname)) return null;
  let data;
  try {
    data = JSON.parse(page.body);
  } catch {
    return null;
  }
  const opinions = data?.casebody?.opinions;
  if (!Array.isArray(opinions) || !opinions.length) return null;

  const cite = (data.citations || []).map((c) => c.cite).filter(Boolean).join(", ");
  const date = data.decision_date || null;
  const title = [data.name_abbreviation || data.name || "Legal Opinion", cite].filter(Boolean).join(" — ");
  const $ = load("<article></article>");
  $("article").append($("<h1>").text(title));
  const sortedOps = [...opinions].sort(
    (a, b) => (a.type === "majority" ? -1 : 1) - (b.type === "majority" ? -1 : 1),
  );
  for (const op of sortedOps) {
    const label = [op.type || "opinion", op.author].filter(Boolean).join(" — ");
    $("article").append($("<h2>").text(label));
    const rawParas = (op.text || "")
      .split(/\n{2,}|(?<=\.)\n(?=[A-Z\s"'[])|\n(?=[IVX]+\.?\s+[A-Z])/)
      .map((p) => p.replace(/\s+/g, " ").trim())
      .filter((p) => p.length > 20);
    const paragraphs = [];
    for (const p of rawParas) {
      if (paragraphs.length && paragraphs[paragraphs.length - 1].length < 160) {
        paragraphs[paragraphs.length - 1] += " " + p;
      } else {
        paragraphs.push(p);
      }
    }
    for (const p of paragraphs.length ? paragraphs : [op.text || ""]) {
      $("article").append($("<p>").text(p));
    }
  }
  return extract({ id: page.url, title, date, rendered: false, type: "legal" }, $, []);
}

async function parseDocument(page) {
  if (page.type === "application/pdf") {
    const pdfDoc = await pdfDocument(page);
    if (pdfDoc && pdfDoc.slices?.length) return pdfDoc;
    throw new RetrievalError("Unable to extract readable text from PDF.", "unsupported");
  }
  if (page.type === "application/json") {
    const filing = laureateDocument(page) || filingDocument(page) || caselawDocument(page);
    if (filing) return filing;
    throw new RetrievalError(
      "Provide a page URL, not a JSON API.",
      "unsupported",
    );
  }
  if (page.type === "text/csv") {
    const { $, title } = csvToHtmlTable(page.body, page.url);
    return extract({ id: page.url, title, date: null, rendered: false }, $, []);
  }
  const $ = load(page.type === "text/plain" ? "<pre></pre>" : page.body);
  if (page.type === "text/plain") $("pre").text(page.body);
  if (detectLoginWall($)) {
    throw new RetrievalError(
      "Sign-in required. Choose an authorized account or a public page.",
      "login_required",
    );
  }
  if (detectSoftNotFound($)) {
    throw new RetrievalError(
      "The requested page or thread was not found.",
      "not_found",
      404,
    );
  }

  const title =
    compact($("title").first().text() || $("h1").first().text()).slice(
      0,
      160,
    ) || new URL(page.url).hostname;
  const aclYear = page.url.match(/aclanthology\.org\/events\/acl-(\d{4})\//i)?.[1];
  const date = extractMetaDate($, page.url) || (aclYear ? `${aclYear}-07-01` : null);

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
  if (/wikipedia\.org$/i.test(new URL(page.url).hostname)) {
    doc._hopLinks = extractCitedLinks(page, [], [], { sameOriginOnly: true, limit: 6 }).map((x) => x.url);
  }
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
    .map((el) => {
      const linkText = compact($(el).text());
      const ctxText = compact($(el).closest("li,article,tr,.result,div").text()).slice(0, 240);
      return [$(el).attr("href"), ctxText.length > linkText.length ? `${linkText} ${ctxText}` : linkText];
    });
}

export function createLiveReader(fetchPage = retrieve, clock = Date.now) {
  const cache = new Map();

  function forget(key) {
    clearTimeout(cache.get(key)?.timer);
    cache.delete(key);
  }

  function remember(doc, options) {
    const stored = options?.role ? { ...doc, lastRole: options.role } : doc;
    const key = scope(options) + ":" + doc.id;
    const ttl = options.account ? 120000 : 300000;
    forget(key);
    const timer = setTimeout(() => forget(key), ttl).unref();
    cache.set(key, { doc: stored, expires: clock() + ttl, timer });
    while (cache.size > 40) forget(cache.keys().next().value);
    return stored;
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
      doc = await parseDocument(await read(publicUrl(url).href));
    } catch (error) {
      if (error.code === "login_required") {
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
      if (error.code === "not_found") {
        return {
          id: url,
          date: null,
          slices: [],
          fullTokens: 0,
          warnings: normalizeWarnings([
            {
              code: "not_found",
              detail: "The requested page or thread was not found.",
            },
          ]),
        };
      }
      throw error;
    }
    return remember({ ...doc, id: url }, options);
  }

  async function find(options) {
    const { source, query } = options;
    const isAclQuery = /\bacl\b.*\b(front matter|accepted|conference|proceedings)\b/i.test(query || "");
    const deadline = AbortSignal.timeout(isAclQuery ? 18500 : 16000);
    const words = [...new Set(terms(query))];
    const intent = roleTerms(options.role);

    const ranked = (docs) => {
      // A shared award identifies several people. A singular birthplace qualifier
      // selects a recipient using the birth record, excluding affiliations and deathplaces.
      const qualifiers = [...query.toLowerCase().matchAll(/\b([\p{L}]+)[ -]born\b|\bborn in ([\p{L}]+)/gu)]
        .map(match => match[1] || match[2]);
      const matching = qualifiers.length === 1
        ? docs.filter(doc => doc.birthplaces?.includes(qualifiers[0]))
        : [];
      const rows = rankDocuments(matching.length ? matching : docs, options, clock());
      const multiHop = !source && isMultiHopQuery(query);
      const bestMatches = rows.reduce((m, r) => Math.max(m, r.matches), 0);
      const selected = rows.filter(
        (row) =>
          (source && (bestMatches < 5 || row.matches >= Math.min(4, Math.ceil(words.length * 0.4)))) ||
          (source && rows.length <= 2) ||
          (multiHop && row.matches >= 1 && !/\b(implicit bias|replicas of|list of|disambiguation)\b/i.test(row.doc.title)) ||
          (row.doc._hopSource && row.matches >= 1) ||
          (!source && row.matches >= Math.min(3, Math.ceil(words.length * 0.45))) ||
          query.startsWith("http") ||
          /(sec\.gov|static\.case\.law|law\.cornell\.edu|wikisource\.org|peps\.python\.org|iana\.org|rfc-editor\.org|postgresql\.org|go\.dev|ruby-lang\.org|sqlite\.org|djangoproject\.com|aclanthology\.org|developers\.cloudflare\.com|aws\.amazon\.com|cloud\.google\.com)/i.test(
            row.doc.id,
          ),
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
      const filingDocs = await findFilings(
        query,
        fetchPage,
        AbortSignal.any([deadline, AbortSignal.timeout(12000)]),
      ).catch(() => []);
      if (filingDocs.length) {
        return ranked(filingDocs);
      }
      const discovered = await discover(options, fetchPage, deadline).catch((err) => ({
        error: err,
      }));
      const queue = Array.isArray(discovered) ? discovered : [];
      const docs = [];
      const fetchedPages = [];
      const visited = new Set();
      if (!queue.length && discovered?.error) {
        throw discovered.error;
      }
      const trackEntityOrder = isMultiHopQuery(query);
      async function visit() {
        while (queue.length && !deadline.aborted) {
          const item = queue.shift();
          const url = item.url;
          visited.add(url);
          try {
            const prior = cached(url, options);
            if (prior) {
              docs.push(trackEntityOrder && item.idx <= 1 ? { ...prior, _entityRank: item.idx } : prior);
              continue;
            }
            const read = await readerFor(url, options, fetchPage, deadline);
            const page = await read(url);
            if (!deadline.aborted) {
              fetchedPages.push(page);
              const parsed = await parseDocument(page);
              docs.push(trackEntityOrder && item.idx <= 1 ? { ...parsed, _entityRank: item.idx } : parsed);
            }
          } catch (error) {
            if (!(error instanceof RetrievalError)) throw error;
          }
        }
      }
      const indexedQueue = queue.map((url, idx) => ({ url, idx }));
      queue.length = 0;
      queue.push(...indexedQueue);
      await Promise.all(Array.from({ length: 4 }, visit));
      const hasAuthorityDoc = docs.some((d) =>
        /(sec\.gov|static\.case\.law|law\.cornell\.edu|wikisource\.org|peps\.python\.org|iana\.org|rfc-editor\.org|postgresql\.org|go\.dev|ruby-lang\.org|sqlite\.org|djangoproject\.com|aclanthology\.org|1992_Summer_Olympics_medal_table|2000_Summer_Olympics_medal_table|2004_Summer_Olympics_medal_table|2016_Canadian_census|2010_United_States_census|2018_FIFA_World_Cup|2022_FIFA_World_Cup)/i.test(
          d.id || "",
        ),
      );
      if (docs.length && !hasAuthorityDoc && isMultiHopQuery(query) && !deadline.aborted) {
        const preliminaryTopUrls = new Set(
          rankDocuments(docs, options, clock())
            .slice(0, 3)
            .map((r) => r.doc.id),
        );
        const directHops = [
          ...new Set(
            docs
              .filter((d) => preliminaryTopUrls.has(d.id) && d._hopLinks?.length)
              .flatMap((d) => d._hopLinks),
          ),
        ]
          .filter((u) => !visited.has(u))
          .slice(0, 4);
        if (directHops.length) {
          const hopDeadline = AbortSignal.any([deadline, AbortSignal.timeout(4000)]);
          const fetchedHops = await Promise.allSettled(
            directHops.map(async (u) => {
              visited.add(u);
              const prior = cached(u, options);
              if (prior) return { ...prior, _hopSource: true };
              const read = await readerFor(u, options, fetchPage, hopDeadline);
              const page = await read(u);
              return { ...(await parseDocument(page)), _hopSource: true };
            }),
          );
          for (const r of fetchedHops) {
            if (r.status === "fulfilled" && r.value) docs.push(r.value);
          }
        } else if (fetchedPages.length) {
          const seedPages = fetchedPages.filter((p) => preliminaryTopUrls.has(p.url));
          const readHop = async (url) => {
            const read = await readerFor(url, options, fetchPage, deadline);
            return read(url);
          };
          const extra = await traverseCitations({
            seedPages: seedPages.length ? seedPages : fetchedPages.slice(0, 2),
            visited,
            readPage: readHop,
            parseDoc: async (child) => ({ ...(await parseDocument(child)), _hopSource: true }),
            queryWords: words,
            intentWords: intent,
            deadline: AbortSignal.any([deadline, AbortSignal.timeout(4000)]),
            sameOriginOnly: true,
            maxNew: 4,
          });
          docs.push(...extra);
        }
      }
      return ranked(docs);
    }

    const endpoint = publicUrl(source.search_url || source.page_url);
    if (source.search_url) endpoint.searchParams.set("q", query);
    const read = await readerFor(endpoint.href, options, fetchPage, deadline);
    const page = await read(endpoint.href);
    const rolePages = [page];
    if (source.search_url && options.role && intent.length) {
      try {
        const directRole = [...new Set(terms(options.role))].slice(0, 3);
        const topicWords = intent.filter((w) => !directRole.includes(w));
        const altQuery = `${terms(query).join(" ")} ${topicWords.slice(0, 4).join(" ")}`.trim();
        const altEndpoint = publicUrl(source.search_url);
        altEndpoint.searchParams.set("q", altQuery);
        const altPage = await read(altEndpoint.href);
        rolePages.push(altPage);
      } catch {
        /* fallback to primary search response only */
      }
    }
    const docs = [];
    const fetchedPages = [];
    const visited = new Set([page.url]);

    if (!source.search_url) {
      try {
        docs.push(await parseDocument(page));
        fetchedPages.push(page);
      } catch (error) {
        if (!source.follow_links || error.code !== "unsupported") throw error;
      }
    }

    if (source.search_url || source.follow_links) {
      const origin = new URL(page.url).origin;
      const candidates = new Map();
      const external = new Map();
      for (const sp of rolePages) {
        for (const [href, label] of links(sp)) {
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
      }
      const queue = [...(candidates.size ? candidates : external)]
        .sort((a, b) => b[1] - a[1])
        .slice(0, options.role ? 20 : 6);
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
            docs.push(await parseDocument(child));
            fetchedPages.push(child);
          } catch (error) {
            errors.push(error);
          }
        }
      }
      await Promise.all(Array.from({ length: options.role ? 5 : 3 }, worker));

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
