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
  const isWiki = /wikipedia\.org$/i.test(new URL(page.url).hostname);
  const seen = new Map();

  if (isWiki) {
    const isWikiArticleHref = (raw) =>
      raw &&
      /^(?:\/wiki\/|https?:\/\/[a-z]+\.wikipedia\.org\/wiki\/)/i.test(raw) &&
      !/\/wiki\/(?:File|Category|Help|Template|Special|Portal|Wikipedia|Talk):/i.test(raw) &&
      !/\/wiki\/(?:United_States|France|Germany|United_Kingdom|England|London|Paris|New_York_City|National_Academy_of_Sciences|NASA)$/i.test(raw);

    $("table.infobox tr").each((_, tr) => {
      const labelCell = ($(tr).find("th").first().text() || "").replace(/\s+/g, " ").trim();
      const isNamesake = /\b(named\s+(?:for|after)|namesake|eponym|etymology)\b/i.test(labelCell);
      const isMaker = /\b(architect|structural engineer|designer|engineer|sculptor|founder|discoverer|inventor|creator)\b/i.test(
        labelCell,
      );
      if (!isNamesake && !isMaker) return;
      $(tr)
        .find("td a[href]")
        .each((__, el) => {
          const rawHref = $(el).attr("href");
          if (!isWikiArticleHref(rawHref)) return;
          try {
            const next = publicUrl(rawHref, page.url);
            if (next.href !== page.url) {
              seen.set(next.href, Math.max(seen.get(next.href) || 0, isNamesake ? 24 : 15));
            }
          } catch {
            /* ignore invalid href */
          }
        });
    });

    $(".mw-parser-output p")
      .slice(0, 6)
      .each((_, p) => {
        const pText = ($(p).text() || "").replace(/\s+/g, " ");
        if (
          !/\b(named\s+(?:for|after)|designed\s+by|architect|founded\s+by|discovered\s+by|built\s+by|invented\s+by|honou?r\s+of)\b/i.test(
            pText,
          )
        ) {
          return;
        }
        const cueIdx = pText.search(
          /\b(named\s+(?:for|after)|designed\s+by|architect|founded\s+by|discovered\s+by|built\s+by|invented\s+by|honou?r\s+of)\b/i,
        );
        const isLeadNamesake = /\b(named\s+(?:for|after)|honou?r\s+of|namesake)\b/i.test(pText);
        $(p)
          .find("a[href]")
          .each((__, el) => {
            const rawHref = $(el).attr("href");
            if (!isWikiArticleHref(rawHref)) return;
            const label = ($(el).text() || "").trim();
            if (!/^[A-Z]/.test(label)) return;
              try {
                const next = publicUrl(rawHref, page.url);
                if (next.href !== page.url) {
                  const pos = pText.indexOf(label);
                  if (cueIdx >= 0 && (pos < cueIdx || pos > cueIdx + 140)) return;
                  seen.set(next.href, Math.max(seen.get(next.href) || 0, isLeadNamesake ? 22 : 18));
                }
              } catch {
              /* ignore invalid href */
            }
          });
      });
  }

  if (isWiki && seen.size > 0) {
    return [...seen.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, Math.min(limit, 3))
      .map(([url, weight]) => ({ url, weight }));
  }

  $("a[href]").slice(0, 250).each((_, el) => {
    const rawHref = $(el).attr("href");
    if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("javascript:")) {
      return;
    }
    if (isWiki && !rawHref.startsWith("/wiki/") && !rawHref.startsWith("https://en.wikipedia.org/wiki/")) {
      return;
    }
    if (isWiki && /\/wiki\/(?:File|Category|Help|Template|Special|Portal|Wikipedia|Talk):/i.test(rawHref)) {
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
          extraDocs.push(await parseDoc(child));
        }
      } catch {
        /* ignore dead or blocked secondary citations */
      }
    }),
  );
  return extraDocs;
}
