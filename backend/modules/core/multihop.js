import { load } from "cheerio";
import { publicUrl } from "../web/transport.js";
import { candidateScore } from "../web/ranking.js";

const PRIMARY_LINK_HINT =
  /\b(original|study|paper|report|filing|opinion|ruling|release notes?|announcement|changelog|official|amendment|supersed|repeal|suspend|notice|recall|policy|guideline|update|correction|methodology|benchmark|measurement|data|table|source|citation|reference|evidence|appendix|footnote|details|read more|full text|thread|replies)\b/i;

const SKIP_EXT_RE = /\.(pdf|zip|gz|tar|png|jpe?g|gif|svg|webp|ico|css|js|mjs|woff2?|mp4|mp3)$/i;

export function extractCitedLinks(page, queryWords, intentWords, { sameOriginOnly = false, limit = 6 } = {}) {
  if (!page || !["text/html", "application/xhtml+xml"].includes(page.type)) return [];
  const $ = load(page.body || "");
  const origin = new URL(page.url).origin;
  const seen = new Map();

  $("a[href]").slice(0, 250).each((_, el) => {
    const rawHref = $(el).attr("href");
    if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("javascript:")) {
      return;
    }
    let next;
    try {
      next = publicUrl(rawHref, page.url);
    } catch {
      return;
    }
    if (next.href === page.url) return;
    if (SKIP_EXT_RE.test(next.pathname)) return;
    if (sameOriginOnly && next.origin !== origin) return;

    const label = ($(el).text() || "").replace(/\s+/g, " ").trim();
    const rel = ($(el).attr("rel") || "").toLowerCase();
    const surrounding = ($(el).parent().text() || "").replace(/\s+/g, " ").trim().slice(0, 240);

    let score = candidateScore(label, next.href, queryWords, intentWords);
    if (PRIMARY_LINK_HINT.test(label) || PRIMARY_LINK_HINT.test(surrounding)) {
      score += 2.2;
    }
    if (rel.includes("citation") || rel.includes("prev") || rel.includes("next")) {
      score += 1;
    }
    if (next.origin !== origin) {
      score += 0.5;
    }
    if (score <= 0) return;

    const prev = seen.get(next.href);
    if (prev === undefined || score > prev) {
      seen.set(next.href, score);
    }
  });

  return [...seen.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([url, weight]) => ({ url, weight }));
}

export async function traverseCitations({
  seedPages,
  visited,
  readPage,
  parseDoc,
  queryWords,
  intentWords,
  deadline,
  sameOriginOnly = true,
  maxNew = 4,
}) {
  if (!seedPages.length || maxNew <= 0 || deadline.aborted) return [];
  const candidates = new Map();

  for (const page of seedPages) {
    const links = extractCitedLinks(page, queryWords, intentWords, {
      sameOriginOnly,
      limit: 6,
    });
    for (const { url, weight } of links) {
      if (visited.has(url)) continue;
      const prev = candidates.get(url);
      if (prev === undefined || weight > prev) {
        candidates.set(url, weight);
      }
    }
  }

  const queue = [...candidates.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxNew)
    .map(([url]) => url);

  const extraDocs = [];
  await Promise.all(
    queue.map(async (url) => {
      if (deadline.aborted || visited.has(url)) return;
      visited.add(url);
      try {
        const child = await readPage(url);
        if (!deadline.aborted) {
          extraDocs.push(parseDoc(child));
        }
      } catch {
        /* ignore dead or blocked secondary citations */
      }
    }),
  );
  return extraDocs;
}
