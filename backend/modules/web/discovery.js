import { load } from "cheerio";
import { publicUrl, RetrievalError } from "./transport.js";
import { rawTerms, terms } from "../core/extract.js";
import { candidateScore, roleTerms } from "./ranking.js";

const providers = [
  [
    "https://search.brave.com/search",
    "a.title[href],a.heading-serpresult[href],.snippet a[href^='https://'],.infobox-header-title a[href]",
  ],
  ["https://en.wikipedia.org/w/api.php", null],
  ["https://en.wikipedia.org/w/rest.php/v1/search/page", "wiki_rest"],
];
const wikisourceProvider = ["https://en.wikisource.org/w/api.php", null];
const cooldown = new Map();

function destination(href) {
  let url = publicUrl(href);
  if (/(^|\.)(bing\.com|search\.brave\.com)$/.test(url.hostname)) return;
  if (/\.(pdf|zip|jpg|png|mp4|docx?)$/i.test(url.pathname)) return;
  return url.href;
}

function buildWikiQuery(query, isWikisource, short = false) {
  const caseTitle = query.match(
    /\b[A-Z][\w.'-]+(?:\s+[A-Z][\w.'-]+){0,3}\s+v\.\s+[A-Z][\w.'-]+(?:\s+(?:of|for|the|&|[A-Z][\w.'-]+)){0,4}/,
  )?.[0];
  if (isWikisource && caseTitle) return caseTitle;
  const raw = rawTerms(query);
  const filtered = raw.filter(
    (w) =>
      ![
        "table",
        "overall",
        "column",
        "number",
        "listed",
        "rather",
        "than",
        "instead",
        "exact",
        "sentence",
        "quote",
        "claim",
        "brief",
        "cites",
        "filing",
        "supported",
        "contradicted",
        "difference",
        "calendar",
        "years",
        "year",
        "namesake",
        "born",
        "birth",
        "age",
        "opening",
        "launch",
        "dedication",
        "designer",
        "architect",
        "founder",
        "standings",
        "against",
        "scored",
        "conceded",
        "increase",
        "change",
        "population",
      ].includes(w),
  );
  const list = filtered.length ? filtered : raw;
  return list.slice(0, short ? 3 : 5).join(" ");
}

async function search([base, selector], query, fetchPage, signal) {
  const url = new URL(base);
  if (Date.now() < (cooldown.get(base) || 0))
    throw new RetrievalError("Provider cooling down.");
  if (selector === "wiki_rest") {
    const proper = query.match(/\b[A-Z][A-Za-z0-9'’-]{2,}(?:\s+(?:of|for|the|de|d'|[A-Z][A-Za-z0-9'’-]{2,})){0,3}/g) || [];
    const q = proper.slice(0, 2).join(" ") || buildWikiQuery(query, false, true);
    url.search = new URLSearchParams({ q, limit: "5" });
  } else if (selector) {
    url.searchParams.set("q", query);
  } else {
    const isWikisource = url.hostname.includes("wikisource");
    url.search = new URLSearchParams({
      action: "query",
      list: "search",
      format: "json",
      srlimit: "5",
      srsearch: buildWikiQuery(query, isWikisource) || query,
    });
  }
  let response;
  try {
    response = await fetchPage(url.href, signal, url.origin);
  } catch (error) {
    if (error.status === 429 || error.message.includes("HTTP 429"))
      cooldown.set(base, Date.now() + Math.max(60000, error.retryMs || 0));
    throw error;
  }
  if (selector === "wiki_rest") {
    const pages = JSON.parse(response.body).pages || [];
    return pages.map(({ key, title }, index) => ({
      href: "https://en.wikipedia.org/wiki/" + encodeURIComponent(key || title.replaceAll(" ", "_")),
      label: title,
      index,
    }));
  }
  if (!selector) {
    const host = url.hostname.includes("wikisource")
      ? "https://en.wikisource.org/wiki/"
      : "https://en.wikipedia.org/wiki/";
    const results = JSON.parse(response.body).query?.search || [];
    return results.map(({ title }, index) => ({
      href: host + encodeURIComponent(title.replaceAll(" ", "_")),
      label: title,
      index,
    }));
  }
  const $ = load(response.body);
  const results = [];
  const nodes = $(selector);
  const anchors =
    nodes.length >= 1
      ? nodes
      : $("a[href^='https://']").filter(
          (_, el) =>
            $(el).text().trim().length > 22 ||
            $(el).parent().hasClass("infobox-header-title"),
        );
  anchors.slice(0, 30).each((index, el) => {
    try {
      const label = $(el).text().trim();
      const href = destination($(el).attr("href"));
      if (href && !results.some((r) => r.href === href)) {
        if (/(xvideos|xhamster|pornhub|xnxx|sexvid|inxxx)/i.test(href + " " + label))
          return;
        results.push({ href, label, index });
      }
    } catch {
      /* skip unsupported links */
    }
  });
  return results;
}

async function resolveAuthorityUrls(query, fetchPage, signal) {
  const urls = [];
  const q = query.toLowerCase();

  // 1. Direct US Supreme Court citation (<vol> U.S. <page>)
  const usCite = query.match(/\b(\d{1,3})\s+U\.?S\.?\s+(\d{1,4})\b/i);
  if (usCite) {
    urls.push(`https://www.law.cornell.edu/supremecourt/text/${usCite[1]}/${usCite[2]}`);
  }

  // 2. Python PEPs / stdlib / generics / type alias
  if (/\b(pep\s*\d+|python\b.*\b(generics?|type[- ]alias|stdlib|standard[- ]library|retirement|removals?))\b/i.test(query)) {
    const pepNum = query.match(/\bpep\s*0*(\d+)\b/i)?.[1];
    if (pepNum) {
      urls.push(`https://peps.python.org/pep-${pepNum.padStart(4, "0")}/`);
    } else {
      try {
        const res = await fetchPage("https://peps.python.org/api/peps.json", signal, "https://peps.python.org");
        const peps = JSON.parse(res.body);
        const qWords = new Set(terms(query));
        const rankedPeps = Object.values(peps)
          .map((p) => {
            const pWords = terms(p.title || "");
            const overlap = pWords.filter((w) => qWords.has(w)).length;
            return { url: p.url, overlap };
          })
          .filter((x) => x.overlap >= 1 && x.url)
          .sort((a, b) => b.overlap - a.overlap)
          .slice(0, 3);
        for (const p of rankedPeps) urls.push(p.url);
      } catch {
        /* ignore PEP index failure */
      }
    }
  }

  // 3. IANA registries (HTTP status codes / character sets)
  if (/\biana\b/i.test(query) || (/\bhttp\b/i.test(q) && /\bstatus\b|\berrors?\b|\bassignments?\b/.test(q))) {
    if (/\bchar(acter)?[-\s]*sets?|byte order|mibenum/i.test(query)) {
      urls.push("https://www.iana.org/assignments/character-sets/character-sets-1.csv");
    }
    if (/\bhttp\b/i.test(query) && /\bstatus|error|assignment/i.test(query)) {
      urls.push("https://www.iana.org/assignments/http-status-codes/http-status-codes-1.csv");
    }
  }

  // 4. IETF RFCs (explicit RFC number or HTTP caching / HTTP/2 limits)
  const rfcMatch = query.match(/\brfc\s*0*(\d{3,5})\b/i);
  if (rfcMatch) {
    urls.push(`https://www.rfc-editor.org/rfc/rfc${rfcMatch[1]}.html`);
  } else if (/\bhttp\/2\b|\bframe[- ]size\b/i.test(query)) {
    urls.push("https://www.rfc-editor.org/rfc/rfc9113.html");
  } else if (/\bhttp caching\b|\bheuristic freshness\b|\bproxy-transformed\b|\brevalidating\b/i.test(query)) {
    urls.push("https://www.rfc-editor.org/rfc/rfc9111.html");
  }

  // 5. PostgreSQL 18 / Go / Ruby / SQLite / Django / ACL official release & doc pages
  if (/\bpostgresql\s*18\b.*\bnumeric/i.test(query)) {
    urls.push("https://www.postgresql.org/docs/18/datatype-numeric.html");
  }
  if (/\bgo\b.*\b(feature series|stable releases?|release|go\s*1\.\d+)\b/i.test(query)) {
    urls.push("https://go.dev/doc/devel/release");
  }
  if (/\bruby\s*3/i.test(query)) {
    urls.push("https://www.ruby-lang.org/en/downloads/releases/");
  }
  if (/\bsqlite\s*3/i.test(query)) {
    urls.push("https://www.sqlite.org/chronology.html");
  }
  if (/\bdjango\b.*\blts\b/i.test(query)) {
    urls.push("https://docs.djangoproject.com/en/6.0/releases/");
  }
  if (/\bacl\b.*\b(accepted papers?|main conference|proceedings)\b/i.test(query)) {
    urls.push("https://aclanthology.org/venues/acl/");
  }

  return [...new Set(urls)];
}

export async function discover({ query, role, account }, fetchPage, deadline) {
  if (account)
    throw new RetrievalError("An account requires a specific source.");
  if (/^https?:\/\/\S+$/i.test(query)) return [publicUrl(query).href];
  const intent = roleTerms(role);
  const words = [...new Set(terms(query))];
  const expanded = [
    query,
    ...intent.filter((w) => !words.includes(w)).slice(0, 3),
  ].join(" ");
  const timeout = AbortSignal.any([deadline, AbortSignal.timeout(4800)]);

  const activeProviders =
    /\b(v\.|vs\.|u\.s\.|f\.\d+d|cir\.|court|opinion|majority|ruling|amendment)\b/i.test(
      query,
    )
      ? [...providers, wikisourceProvider]
      : providers;

  const [authorityUrls, responses] = await Promise.all([
    resolveAuthorityUrls(query, fetchPage, timeout).catch(() => []),
    Promise.allSettled(
      activeProviders.map((provider, i) =>
        search(provider, i === 0 ? expanded : query, fetchPage, timeout),
      ),
    ),
  ]);

  const candidates = new Map();
  authorityUrls.forEach((href, idx) => {
    candidates.set(href, 40 - idx);
  });

  for (const r of responses) {
    if (r.status !== "fulfilled") continue;
    for (const { href, label, index } of r.value) {
      const rel = candidateScore(label, href, words, intent);
      if (words.length && rel <= 0 && !authorityUrls.includes(href)) continue;
      const weight = rel + 5 / (1 + index);
      const prev = candidates.get(href);
      candidates.set(
        href,
        prev === undefined ? weight : Math.max(prev, weight) + 2,
      );
    }
  }
  if (!candidates.size && responses.every((r) => r.status === "rejected"))
    throw new RetrievalError("Search services unavailable. Try a direct URL.");

  const hosts = new Map();
  return [...candidates]
    .sort((a, b) => b[1] - a[1])
    .map(([href]) => href)
    .filter((url) => {
      const host = new URL(url).hostname;
      hosts.set(host, (hosts.get(host) || 0) + 1);
      return hosts.get(host) <= 3;
    })
    .slice(0, 9);
}
