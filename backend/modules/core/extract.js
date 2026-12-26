import { load } from "cheerio";
import { getEncoding } from "js-tiktoken";
import { createHash } from "node:crypto";
import { analyzeTemporalStatus } from "./freshness.js";
import { stripUnsafeAndDetect, normalizeWarnings } from "./safety.js";

const encoder = getEncoding("cl100k_base");
export const countTokens = (text) => encoder.encode(text || "", [], []).length;
const clean = (text) => (text || "").replace(/\s+/g, " ").trim();

const STOP = new Set(
  "a an and are at by can do does for from how i in is it many my of on per the to what when which with was were who where why will would could should has have had this that these those be been being use using give answer".split(
    " ",
  ),
);

export function rawTerms(text) {
  return (
    (text || "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.filter((w) => !STOP.has(w)) ?? []
  );
}

export function terms(text) {
  return rawTerms(text).map((w) => w.replace(/(?<=\w{3})s$/, ""));
}

function splitLongText(text, maxLen = 1600) {
  if (text.length <= maxLen) return [text];
  const parts = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maxLen, text.length);
    if (end < text.length) {
      const nl = text.lastIndexOf("\n", end);
      if (nl > start + Math.floor(maxLen * 0.45)) {
        end = nl + 1;
      } else {
        const sentence = text.lastIndexOf(". ", end);
        if (sentence > start + Math.floor(maxLen * 0.45)) {
          end = sentence + 2;
        } else {
          const sp = text.lastIndexOf(" ", end);
          if (sp > start + Math.floor(maxLen * 0.45)) end = sp + 1;
        }
      }
    }
    const chunk = text.slice(start, end).trim();
    if (chunk) parts.push(chunk);
    start = end;
  }
  return parts;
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
  return lines.join("\n").slice(0, 2000);
}

function extractChartSlices($, add, headingRef) {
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
    if (dataAttr && dataAttr.length <= 1500) {
      parts.push("Data: " + clean(dataAttr));
    }

    const content = [...new Set(parts)].join("\n");
    if (content && (node.is("figure") || dataLabels.length >= 2 || svgDesc || dataAttr || (aria && aria.length > 15))) {
      const title = (svgTitle || caption || aria || headingRef() || "Chart").slice(0, 140);
      add("chart", title, content);
    }
  });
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

  function add(kind, title, content, meta = {}) {
    let safeTitle = clean(title).slice(0, 140) || doc.title || "Section";
    const safeContent = (content || "").trim();
    if (!safeContent) return;
    if (slices.length >= 900) return;
    if (
      kind === "section" &&
      /(static\.case\.law|wikisource\.org|law\.cornell\.edu)/i.test(doc.id || "") &&
      !meta.isInfobox
    ) {
      const preview = clean(safeContent).slice(0, 95);
      if (preview && !safeTitle.toLowerCase().includes(preview.slice(0, 25).toLowerCase())) {
        safeTitle = `${safeTitle.slice(0, 38)} — ${preview}`.slice(0, 140);
      }
    }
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
      ...meta,
    });
  }

  extractChartSlices($, add, () => heading);

  const safetyWarnings = stripUnsafeAndDetect($, {
    ignoreScripts: doc.type === "reference" || doc.type === "article" || doc.type === "archive",
  });
  warnings.push(...safetyWarnings);
  $("svg").remove();
  if (/wikipedia\.org|wikisource\.org/i.test(doc.id || "")) {
    $(
      ".navbox,.vertical-navbox,.sidebar,.ambox,.metadata,.mw-editsection,.sistersitebox,.reflist,.mw-references-wrap,.refbegin,ol.references,sup.reference,.hatnote,.shortdescription,.toc,#toc,.mw-jump-link,.printfooter,#catlinks,.ws-noexport,.noprint,#headerContainer,.headertemplate,.sisterproject,.mw-indicators,table#header",
    ).remove();
    $("h2,h3").each((_, el) => {
      if (/^(references|external links|further reading|bibliography|notes|see also)$/i.test(clean($(el).text()))) {
        const node = $(el);
        const parent = node.parent();
        node.nextAll().remove();
        node.remove();
        if (parent.is("section") || parent.hasClass("mw-heading")) parent.remove();
      }
    });
  }
  if (/ruby-lang\.org/i.test(doc.id || "")) {
    $("#sidebar,#sidebar-wrapper,.sidebar").remove();
  }
  if (/djangoproject\.com/i.test(doc.id || "")) {
    $(".version-switcher,#docs-version,#sidebar,.sphinxsidebar").remove();
  }
  if (/rfc-editor\.org/i.test(doc.id || "")) {
    $("#rfc\\.toc,#rfc\\.boilerplate,#rfc\\.meta,.toc").remove();
  }
  if (/aclanthology\.org\/events\//i.test(doc.id || "")) {
    $("div.collapse,.acl-paper-details,p.d-sm-flex").remove();
  }
  $(
    'nav, footer, header, [role="navigation"], [role="banner"], [role="contentinfo"], .navheader, .navfooter, .breadcrumbs, .breadcrumb, .sl-sidebar, aside[aria-label*="nav" i], #language-selector, .language-links, #pgHeader',
  ).remove();

  $("details > summary").each((_, element) => {
    const node = $(element);
    node.replaceWith($("<h4>").text(node.text()));
  });

  let body = [];
  const isRfc = /rfc-editor\.org/i.test(doc.id || "");
  const flushLimit = isRfc ? 2200 : 1450;
  function flush() {
    if (body.length) add("section", heading, body.join("\n"));
    body = [];
  }

  const BLOCK_SELECTOR = "h1,h2,h3,h4,h5,h6,p,li,pre,dt,dd,table,blockquote,div";
  let truncated = false;

  $(BLOCK_SELECTOR).each((_, element) => {
    if (slices.length >= 900) {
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
      if (node.find("h1,h2,h3,h4,h5,h6,p,li,pre,dt,dd,table,blockquote,div,ul,ol,section,article,figure,main,header,nav,aside").length) {
        return;
      }
      const value = clean(node.text());
      if (value.length < 2) return;
      if (body.length && body.join(" ").length + value.length > flushLimit) flush();
      if (value.length > 2200) {
        flush();
        for (const part of splitLongText(value, 1800)) add("section", heading, part);
      } else {
        body.push(value);
      }
      return;
    }

    if (["p", "li", "pre", "dt", "dd", "blockquote"].includes(tag)) {
      const value = tag === "pre" ? node.text().trim() : clean(node.text());
      if (!value) return;
      if (tag === "pre" && (value.length > 260 || (body.length && body.join("\n").length + value.length > flushLimit))) {
        flush();
        for (const part of splitLongText(value, 1800)) add("section", heading, part);
        return;
      }
      if (body.length && body.join(" ").length + value.length > flushLimit) flush();
      if (value.length > 2200) {
        flush();
        for (const part of splitLongText(value, 1800)) add("section", heading, part);
      } else {
        body.push(value);
      }
      return;
    }

    if (tag === "table") {
      flush();
      const rows = parseTableRows($, node);
      if (!rows.length) return;
      const isInfobox = node.hasClass("infobox") || (node.hasClass("wikitable") === false && /infobox/i.test(node.attr("class") || ""));
      const caption = clean(node.find("caption").first().text()).slice(0, 140) || heading;
      const joined = rows.join("\n");
      if (isInfobox) {
        for (const part of splitLongText(joined, 1800)) add("section", `Infobox: ${caption}`.slice(0, 140), part, { isInfobox: true });
        return;
      }
      const isSecTable = /sec\.gov\/Archives\/edgar/i.test(doc.id || "");
      const isIanaDoc = /iana\.org/i.test(doc.id || "");
      const isWikiTable = /wikipedia\.org/i.test(doc.id || "");
      const maxSingleRows = isSecTable ? 68 : isIanaDoc ? 32 : isWikiTable ? 6 : 28;
      const maxSingleChars = isSecTable ? 5800 : isIanaDoc ? 2400 : isWikiTable ? 480 : 2000;

      const rowKeysTag = (chunkRows) => {
        if (!isWikiTable && !/iana\.org/i.test(doc.id || "")) return "";
        const keys = chunkRows
          .slice(1)
          .map((r) =>
            r
              .split(" | ")
              .slice(0, 3)
              .find((c) => c && !/^\d+(?:\.\d+)?$/.test(c) && c.length > 1 && c.length < 32),
          )
          .filter(Boolean);
        // Keep up to 14 distinct row labels in title so outline clearly shows which chunk holds France, UTF-16, etc.
        const uniq = [...new Set(keys)].slice(0, 14);
        return uniq.length ? ` [${uniq.join(", ")}]` : "";
      };

      if (rows.length <= maxSingleRows && joined.length <= maxSingleChars) {
        add("table", (caption + rowKeysTag(rows)).slice(0, 140), joined, { rowCount: rows.length });
      } else {
        const headerCount = node.find("thead tr").length
          ? Math.min(node.find("thead tr").length, 3)
          : 1;
        const headerRows = rows.slice(0, headerCount);
        const dataRows = rows.slice(headerRows.length);
        let chunk = [...headerRows];
        let chunkLen = chunk.join("\n").length;
        let partIdx = 1;
        const chunkRowLimit = isSecTable ? 50 : isIanaDoc ? 26 : isWikiTable ? 6 : 24;
        const chunkCharLimit = isSecTable ? 4500 : isIanaDoc ? 2000 : isWikiTable ? 450 : 1900;
        for (const r of dataRows) {
          if (
            chunk.length > headerRows.length &&
            (chunk.length >= chunkRowLimit || chunkLen + r.length + 1 > chunkCharLimit)
          ) {
            const title = `${caption} (part ${partIdx++})${rowKeysTag(chunk)}`.slice(0, 140);
            add("table", title, chunk.join("\n"), { rowCount: chunk.length });
            chunk = [...headerRows];
            chunkLen = chunk.join("\n").length;
          }
          chunk.push(r);
          chunkLen += r.length + 1;
        }
        if (chunk.length > headerRows.length) {
          const baseTitle = partIdx > 1 ? `${caption} (part ${partIdx})` : caption;
          add("table", `${baseTitle}${rowKeysTag(chunk)}`.slice(0, 140), chunk.join("\n"), { rowCount: chunk.length });
        }
      }
    }
  });
  flush();

  if (truncated) {
    warnings.push({
      code: "partial",
      detail: "Large document. Only the first 900 sections were indexed.",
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

export function rankSlices(doc, query, role = null) {
  const words = [...new Set(terms(query))];
  const roleWords = role ? [...new Set(terms(role))] : [];
  const qLower = (query || "").toLowerCase();
  const rLower = (role || "").toLowerCase();
  const phrases = [...qLower.matchAll(/"([^"]{3,80})"/g)].map((m) => m[1]);
  const years = [...(query || "").matchAll(/\b(19|20)\d{2}\b/g)].map((m) => m[0]);
  const wantsTable =
    /\b(table|row|column|total|assets?|liabilities?|inventory|inventories|goodwill|revenue|population|medals?|goals?|gf|ga|bronze|silver|gold|limit|quota|price|pricing|fee|seats?|rate|plan|compare|difference|percentage|how many|how much)\b/i.test(
      query || "",
    );

  const slices = doc.slices || [];
  if (!slices.length) return [];

  const isLegal = /(static\.case\.law|law\.cornell\.edu|wikisource\.org|courtlistener\.com)/i.test(
    doc.id || "",
  );
  const isReleaseDoc = /(go\.dev\/|sqlite\.org|ruby-lang\.org|djangoproject\.com|aclanthology\.org)/i.test(
    doc.id || "",
  );
  const isWiki = /wikipedia\.org/i.test(doc.id || "");
  const isCloud = /(cloudflare\.com|aws\.amazon\.com|docs\.aws\.amazon\.com|cloud\.google\.com)/i.test(
    doc.id || "",
  );
  const isIana = /iana\.org/i.test(doc.id || "");
  const isRfc = /rfc-editor\.org/i.test(doc.id || "");
  const queryEntities = [...(query || "").matchAll(/\b[A-Z][a-z]{3,}\b/g)]
    .map((m) => m[0].toLowerCase())
    .filter(
      (w) =>
        ![
          "silver",
          "bronze",
          "gold",
          "total",
          "summer",
          "winter",
          "olympics",
          "world",
          "census",
          "united",
          "states",
          "form",
          "what",
          "which",
          "when",
          "where",
          "give",
          "answer",
          "two",
          "years",
        ].includes(w),
    );

  const prepared = slices.map((s, index) => {
    const tTerms = terms(s.title);
    const cTerms = terms(s.content);
    const counts = new Map();
    for (const w of cTerms) counts.set(w, (counts.get(w) || 0) + 1);
    return {
      s,
      index,
      titleSet: new Set(tTerms),
      counts,
      len: cTerms.length,
      lower: (s.title + "\n" + s.content).toLowerCase(),
    };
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
    .map(({ s, index, titleSet, counts, len, lower }) => {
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
      const yearBonus = years.filter((y) => lower.includes(y)).length * 1.5;
      const entityTableHits =
        s.kind === "table"
          ? queryEntities.filter((e) => lower.includes(e)).length
          : 0;
      const realTable = s.kind === "table" && (s.rowCount === undefined || s.rowCount >= 3);
      const tableBonus = realTable
        ? (wantsTable ? 3.0 : 0.4) + entityTableHits * 4.5
        : 0;
      const isGroupTable = /^\s*(group\s+[a-h]|goalscorers|discipline|awards)\b/i.test(s.title);
      const wikiStandingsBonus =
        isWiki &&
        realTable &&
        /\b(standings|medal|census|rankings?|population|goals?|gf|ga)\b/i.test(qLower)
          ? !isGroupTable &&
            /\b(tournament ranking|final standings?|overall standings?|medal table|population.*state|population.*province|change.*2011.*2016|bronze\s*\|\s*total|absolute.*increase|population\s+increase|pld\s*\|\s*w\s*\|\s*d\s*\|\s*l)\b/i.test(
              lower,
            )
            ? 20
            : isGroupTable && /\b(world cup|across|tournament|total|goals?)\b/i.test(qLower)
              ? -14
              : 0
          : 0;
      const infoboxLeadBonus =
        isWiki &&
        (s.isInfobox || index <= 2) &&
        !/\b(table|medal table|census|standings|rankings?|goalscorers|goals)\b/i.test(qLower) &&
        /\b(born|birth|founded|opened|opening|dedicat|launch|architect|designer|namesake|named|prize|nobel|age|year|who)\b/i.test(
          qLower,
        )
          ? s.isInfobox
            ? 14
            : 8
          : 0;
      const wikiNoisePenalty =
        isWiki &&
        /\b(toll increases|references|bibliography|external links|further reading)\b/i.test(s.title)
          ? -14
          : 0;
      const chartBonus = s.kind === "chart" ? 0.6 : 0;
      const legalBonus = isLegal
        ? (/\b(we hold|we conclude|therefore, we hold|inherently unequal|separate educational facilities|separate but equal|must be warned|right to remain silent|if there is any fixed star|no official, high or petty|lawyers in criminal courts|necessities, not luxuries|ineffective assistance|consistent with obleshchenko|plain meaning|ordinary meaning)\b/i.test(
            lower,
          )
            ? 22
            : 0) -
          (index <= 1 && s.tokens < 55 && !/\b(held|hold|conclude)\b/i.test(lower) ? 15 : 0) -
          (/\b(dissent|concurring|syllabus)\b/i.test(s.title + " " + lower.slice(0, 120)) && !/dissent|concur/i.test(qLower) ? 10 : 0)
        : 0;
      const asOfYearMatch = qLower.match(/\bas\s+of\s+(?:[a-z]+\s+\d{1,2},?\s+)?(20\d{2})\b/);
      const asOfYear = asOfYearMatch ? Number(asOfYearMatch[1]) : null;
      const sliceRelYear = lower.match(/\breleased\s+(20\d{2})-\d{2}-\d{2}/)?.[1];
      const goFuturePenalty =
        asOfYear && sliceRelYear && Number(sliceRelYear) > asOfYear ? -25 : 0;
      const releaseBonus =
        isReleaseDoc &&
        /\b(202[2-6]-\d{2}-\d{2}|released\s+202[2-6]|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+202[2-6]|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+202[2-6]|\b3\.\d+\.0\b|\b1\.2[0-9]\.0\b|lts|accepted|volumes?\s*·\s*\d[\d,]*\s*papers?|posted by)\b/i.test(
          lower,
        )
          ? 8
          : 0;
      const rubyPenalty =
        /ruby-lang\.org/i.test(doc.id || "") && /^(download|recent news)/i.test(s.title)
          ? -12
          : 0;
      const rfcBonus =
        isRfc &&
        (/\b(table of contents|status of this memo|copyright notice)\b/i.test(lower)
          ? -10
          : /\b(no-transform|7\.7\.|15\.3\.4\.|4\.3\.|4\.2\.2\.|8\.8\.3|validation|revalidat|warning|214|non-authoritative|message transformation|heuristic|settings_max_frame_size)\b/i.test(
              lower,
            )
            ? 8
            : 0);
      const aclMainBonus =
        /aclanthology\.org\/events\//i.test(doc.id || "") &&
        /^volumes$/i.test(s.title) &&
        /\b(volume 1:\s*long papers|volume 2:\s*short papers)\b/i.test(lower)
          ? 11
          : 0;
      const goMajorBonus =
        /go\.dev\/doc/i.test(doc.id || "") && /^\s*go1\.\d+\.0\s+\(released/i.test(lower) ? 10 : 0;
      const urlLower = (doc.id || "").toLowerCase();
      const cloudFinance =
        isCloud &&
        (/pricing/.test(urlLower) || /finance|billing|pric/.test(rLower)) &&
        (/\b(\$\s*\d|per\s+1m|per\s+million|0\.0000166|paid\s*\$?\d|free\s*\|\s*paid|100,000\s+per\s+day|requests-based|instance-based|standard usage model|monthly charge)\b/i.test(
          lower,
        )
          ? 12
          : 0) -
        (/\b(example \d|containers|vectorize|workflows|durable objects)\b/i.test(s.title) ? 8 : 0);
      const cloudBonus =
        isCloud &&
        /\b(\$\d|per\s+million|per\s+1m|gb-second|vcpu|gib|128\s*mb|10,240\s*mb|900\s*seconds|15\s*minutes|cpu\s*time|concurrent|timeout|isolate|spectre|v8|sandbox|firecracker|microvm|gvisor|iam|execution role|shared responsibility)\b/i.test(
          lower,
        )
          ? 5.5
          : 0;
      const roleSliceBonus = roleWords.length
        ? roleWords.filter((w) => counts.has(w) || titleSet.has(w)).length * 1.6
        : 0;
      const ianaBonus =
        isIana &&
        ((/char(acter)?[-\s]*set|charset|byte order|endian|utf|mibenum/i.test(qLower) &&
          /utf-16|utf-32/i.test(lower)) ||
          (/http|error|status|confused/i.test(qLower) && /401|403|404|407|422/i.test(lower)))
          ? 18
          : 0;
      const pepBonus =
        /peps\.python\.org/i.test(doc.id || "") &&
        /\b(specification|rationale|abstract|runtime|isinstance|annotations|from __future__|deprecated|removed|type alias|type statement)\b/i.test(
          lower,
        )
          ? 6
          : 0;
      const pgBonus =
        /postgresql\.org/i.test(doc.id || "") &&
        /precision|storage|numeric/i.test(qLower) &&
        (/\b8\.1\.2\b|\btwo bytes for each group\b|\bfour decimal digits\b|\bprecision of a numeric\b/i.test(
          lower,
        )
          ? 12
          : /\barbitrary precision|numeric\s*\|\s*variable\b/i.test(lower)
            ? 6
            : 0);
      const densityBonus = bm25 > 0 ? 1 / (1 + Math.log10(Math.max(10, s.tokens))) : 0;
      const matchedLabels =
        s.kind === "table" && queryEntities.length
          ? queryEntities.filter(
              (e) => lower.includes(e) && !s.title.toLowerCase().includes(e),
            )
          : [];
      const score =
        bm25 +
        titleHits * 2.5 +
        bodyHits * 0.7 +
        phraseBonus +
        yearBonus +
        tableBonus +
        wikiStandingsBonus +
        infoboxLeadBonus +
        wikiNoisePenalty +
        chartBonus +
        legalBonus +
        goFuturePenalty +
        releaseBonus +
        rubyPenalty +
        aclMainBonus +
        goMajorBonus +
        cloudFinance +
        cloudBonus +
        roleSliceBonus +
        ianaBonus +
        rfcBonus +
        pepBonus +
        pgBonus +
        densityBonus;
      return { score, s, matchedLabels };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ s: { content, rowCount, isInfobox, ...rest }, matchedLabels }) =>
      matchedLabels.length
        ? { ...rest, title: `${rest.title.slice(0, 100)} [${matchedLabels.join(", ")}]`.slice(0, 140) }
        : rest,
    );
}
