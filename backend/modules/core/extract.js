import { load } from "cheerio";
import { getEncoding } from "js-tiktoken";
import { createHash } from "node:crypto";
import { analyzeTemporalStatus } from "./freshness.js";
import { stripUnsafeAndDetect, normalizeWarnings } from "./safety.js";

const encoder = getEncoding("cl100k_base");
export const countTokens = (text) => encoder.encode(text || "", [], []).length;
const clean = (text) => (text || "").replace(/\s+/g, " ").trim();

const STOP = new Set(
  "a an and are at by can do does for from how i in is it many my of on per the to what when which with was were who where why will would could should has have had this that these those be been being".split(
    " ",
  ),
);

export function terms(text) {
  return (
    (text || "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.filter((w) => !STOP.has(w))
      .map((w) => w.replace(/(?<=\w{3})s$/, "")) ?? []
  );
}

function splitLongText(text, maxLen = 5000) {
  if (text.length <= maxLen) return [text];
  const parts = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maxLen, text.length);
    if (end < text.length) {
      const nl = text.lastIndexOf("\n", end);
      if (nl > start + Math.floor(maxLen * 0.5)) {
        end = nl + 1;
      } else {
        const sp = text.lastIndexOf(" ", end);
        if (sp > start + Math.floor(maxLen * 0.5)) end = sp + 1;
      }
    }
    const chunk = text.slice(start, end).trim();
    if (chunk) parts.push(chunk);
    start = end;
  }
  return parts;
}

function extractChartSlices($, add, headingRef) {
  // Capture embedded JSON chart data (e.g. script[type="application/json"]) safely before scripts are stripped.
  $('script[type="application/json"], script[data-chart], script[data-series]').each((_, el) => {
    const raw = $(el).html()?.trim() || "";
    if (!raw || raw.length > 12000) return;
    if (!/\b(series|datasets?|labels|chart|values|dataPoints)\b/i.test(raw)) return;
    try {
      const parsed = JSON.parse(raw);
      const summary = formatChartJson(parsed);
      if (summary) {
        const title = clean(parsed.title || parsed.caption || headingRef()).slice(0, 140) || "Embedded chart data";
        add("chart", title, summary);
      }
    } catch {
      /* ignore invalid JSON */
    }
  });

  // Capture SVG / canvas / figure charts that carry accessible labels or captions.
  $("figure, svg, canvas").each((_, el) => {
    const node = $(el);
    if (el.name === "svg" && node.parents("figure").length) return;
    if (el.name === "canvas" && node.parents("figure").length) return;
    if (node.is("figure") && !node.find("svg,canvas,img[alt]").length) return;

    const caption = clean(node.find("figcaption").first().text());
    const aria = clean(node.attr("aria-label") || node.find("[aria-label]").first().attr("aria-label"));
    const svgTitle = clean(node.find("title").first().text());
    const svgDesc = clean(node.find("desc").first().text());
    const dataLabels = node
      .find("text")
      .toArray()
      .map((t) => clean($(t).text()))
      .filter(Boolean);
    const dataAttr = node.attr("data-chart") || node.attr("data-values") || node.attr("data-series") || "";

    const parts = [svgTitle, aria, caption, svgDesc].filter(Boolean);
    if (dataLabels.length >= 2) {
      parts.push("Labels: " + dataLabels.slice(0, 40).join(" | "));
    }
    if (dataAttr && dataAttr.length <= 2000) {
      parts.push("Data: " + clean(dataAttr));
    }

    const content = [...new Set(parts)].join("\n");
    if (content && (node.is("figure") || dataLabels.length >= 2 || svgDesc || dataAttr || (aria && aria.length > 15))) {
      const title = (svgTitle || caption || aria || headingRef() || "Chart").slice(0, 140);
      add("chart", title, content);
    }
  });
}

function formatChartJson(obj) {
  if (!obj || typeof obj !== "object") return "";
  const lines = [];
  if (Array.isArray(obj.labels)) {
    lines.push("Labels | " + obj.labels.slice(0, 30).join(" | "));
  }
  const series = obj.datasets || obj.series || obj.dataPoints;
  if (Array.isArray(series)) {
    for (const s of series.slice(0, 12)) {
      if (s && typeof s === "object") {
        const name = s.label || s.name || "Series";
        const vals = Array.isArray(s.data)
          ? s.data.slice(0, 30).join(" | ")
          : Array.isArray(s.values)
            ? s.values.slice(0, 30).join(" | ")
            : "";
        if (vals) lines.push(`${name} | ${vals}`);
      }
    }
  }
  return lines.join("\n").slice(0, 5000);
}

function parseTableRows($, tableNode) {
  const trs = tableNode.find("tr").toArray();
  const rows = [];
  for (const row of trs) {
    const cells = $(row)
      .children("td,th")
      .toArray()
      .flatMap((cell) => {
        const text = clean($(cell).text());
        const colspan = Math.min(Math.max(Number($(cell).attr("colspan")) || 1, 1), 8);
        return colspan > 1 ? [text, ...Array(colspan - 1).fill("")] : [text];
      });
    if (cells.some(Boolean)) rows.push(cells.join(" | "));
  }
  return rows;
}

export function extractDocument(doc, $ = load(doc.html || ""), incomingWarnings = []) {
  const warnings = [...incomingWarnings];
  const slices = [];
  let heading = doc.title || "Document";

  function add(kind, title, content) {
    const safeTitle = clean(title).slice(0, 140) || doc.title || "Section";
    const safeContent = (content || "").trim();
    if (!safeContent) return;
    if (slices.length >= 400) return;
    const slice_id = createHash("sha256")
      .update(JSON.stringify([doc.id, doc.date || "", slices.length, safeTitle, safeContent]))
      .digest("hex")
      .slice(0, 20);
    slices.push({
      kind,
      title: safeTitle,
      content: safeContent,
      tokens: countTokens(safeContent),
      slice_id,
    });
  }

  // Extract chart data BEFORE removing <script> and <svg>.
  extractChartSlices($, add, () => heading);

  // Strip hidden/injected content and detect visible prompt injection (preserving quoted examples).
  const safetyWarnings = stripUnsafeAndDetect($, {
    ignoreScripts: doc.type === "reference" || doc.type === "article" || doc.type === "archive",
  });
  warnings.push(...safetyWarnings);
  $("svg").remove();

  // Promote <details><summary> into headings so collapsed sections remain searchable.
  $("details > summary").each((_, element) => {
    const node = $(element);
    node.replaceWith($("<h4>").text(node.text()));
  });

  let body = [];
  function flush() {
    if (body.length) add("section", heading, body.join("\n"));
    body = [];
  }

  const BLOCK_SELECTOR = "h1,h2,h3,h4,h5,h6,p,li,pre,dt,dd,table,blockquote,div";
  let truncated = false;

  $(BLOCK_SELECTOR).each((_, element) => {
    if (slices.length >= 400) {
      truncated = true;
      return false;
    }
    const node = $(element);
    if (node.parents("table,li,pre,blockquote,dd,figure").length) return;

    const tag = element.name;
    if (/^h[1-6]$/.test(tag)) {
      flush();
      heading = clean(node.text()).slice(0, 140) || doc.title;
      return;
    }

    if (tag === "div") {
      // Only treat leaf divs that contain no structural block children as paragraphs.
      if (node.children("h1,h2,h3,h4,h5,h6,p,li,pre,dt,dd,table,blockquote,div,ul,ol,section,article,figure").length) {
        return;
      }
      const value = clean(node.text());
      if (value.length < 2) return;
      if (body.length && body.join(" ").length + value.length > 1100) flush();
      for (const part of splitLongText(value, 5000)) {
        if (body.length) flush();
        body.push(part);
      }
      return;
    }

    if (["p", "li", "pre", "dt", "dd", "blockquote"].includes(tag)) {
      const value = tag === "pre" ? node.text().trim() : clean(node.text());
      if (!value) return;
      if (tag === "pre") {
        flush();
        for (const part of splitLongText(value, 5000)) add("section", heading, part);
        return;
      }
      if (body.length && body.join(" ").length + value.length > 1100) flush();
      if (value.length > 5000) {
        flush();
        for (const part of splitLongText(value, 5000)) add("section", heading, part);
      } else {
        body.push(value);
      }
      return;
    }

    if (tag === "table") {
      flush();
      const rows = parseTableRows($, node);
      if (!rows.length) return;
      const caption = clean(node.find("caption").first().text()).slice(0, 140) || heading;
      const joined = rows.join("\n");

      // Chunk large tables while repeating the header row(s) on every chunk.
      if (rows.length <= 45 && joined.length <= 5000) {
        add("table", caption, joined);
      } else {
        const headerRows = node.find("thead tr").length
          ? rows.slice(0, Math.min(node.find("thead tr").length, 3))
          : rows.slice(0, 1);
        const dataRows = rows.slice(headerRows.length);
        let chunk = [...headerRows];
        let chunkLen = chunk.join("\n").length;
        let partIdx = 1;
        for (const r of dataRows) {
          if (chunk.length > headerRows.length && (chunk.length >= 35 || chunkLen + r.length + 1 > 4200)) {
            add("table", `${caption} (part ${partIdx++})`, chunk.join("\n"));
            chunk = [...headerRows];
            chunkLen = chunk.join("\n").length;
          }
          chunk.push(r);
          chunkLen += r.length + 1;
        }
        if (chunk.length > headerRows.length) {
          add("table", partIdx > 1 ? `${caption} (part ${partIdx})` : caption, chunk.join("\n"));
        }
      }
    }
  });
  flush();

  if (truncated) {
    warnings.push({
      code: "partial",
      detail: "Large document. Only the first 400 sections were indexed.",
    });
  }

  const text = slices.map((s) => s.title + "\n" + s.content).join("\n");
  const temporal = analyzeTemporalStatus({
    date: doc.date,
    title: doc.title,
    text,
    type: doc.type,
  });
  warnings.push(...temporal.warnings);

  return {
    ...doc,
    warnings: normalizeWarnings(warnings),
    slices,
    text,
    fullTokens: countTokens(text),
    temporalStatus: temporal.status,
    effectiveDate: temporal.effectiveDate,
    versions: temporal.versions,
  };
}

export function rankSlices(doc, query) {
  const words = [...new Set(terms(query))];
  const qLower = (query || "").toLowerCase();
  const phrases = [...qLower.matchAll(/"([^"]{3,80})"/g)].map((m) => m[1]);
  const years = [...(query || "").matchAll(/\b(19|20)\d{2}\b/g)].map((m) => m[0]);
  const wantsTable =
    /\b(table|row|column|total|assets?|liabilities?|inventory|inventories|goodwill|revenue|population|medals?|goals?|gf|ga|bronze|silver|gold|limit|quota|price|pricing|fee|seats?|rate|plan|compare|difference|percentage|how many|how much)\b/i.test(
      query || "",
    );

  const slices = doc.slices || [];
  if (!slices.length) return [];

  const prepared = slices.map((s) => {
    const tTerms = terms(s.title);
    const cTerms = terms(s.content);
    const counts = new Map();
    for (const w of cTerms) counts.set(w, (counts.get(w) || 0) + 1);
    return { s, titleSet: new Set(tTerms), counts, len: cTerms.length, lower: (s.title + "\n" + s.content).toLowerCase() };
  });

  const n = prepared.length;
  const avgLen = Math.max(1, prepared.reduce((sum, p) => sum + p.len, 0) / n);
  const idf = new Map(
    words.map((w) => {
      const df = prepared.filter((p) => p.counts.has(w) || p.titleSet.has(w)).length;
      return [w, Math.log(1 + (n - df + 0.5) / (df + 0.5))];
    }),
  );

  return prepared
    .map(({ s, titleSet, counts, len, lower }) => {
      let bm25 = 0;
      let titleHits = 0;
      let bodyHits = 0;
      for (const w of words) {
        if (titleSet.has(w)) titleHits++;
        const tf = counts.get(w) || 0;
        if (tf) {
          bodyHits++;
          bm25 += (idf.get(w) * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * len) / avgLen));
        }
      }
      const phraseBonus = phrases.filter((p) => lower.includes(p)).length * 4;
      const yearBonus = years.filter((y) => lower.includes(y)).length * 1.2;
      const tableBonus = s.kind === "table" ? (wantsTable ? 1.8 : 0.4) : 0;
      const chartBonus = s.kind === "chart" ? 0.6 : 0;
      // Slightly favor concise slices when relevance ties to boost token savings.
      const densityBonus = bm25 > 0 ? 1 / (1 + Math.log10(Math.max(10, s.tokens))) : 0;
      const score =
        bm25 + titleHits * 2.4 + bodyHits * 0.6 + phraseBonus + yearBonus + tableBonus + chartBonus + densityBonus;
      return { score, s };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ s: { content, ...rest } }) => rest);
}
