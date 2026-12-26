const MONTHS = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
  apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
  aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9,
  nov: 10, november: 10, dec: 11, december: 11,
};

function validIso(year, month, day) {
  if (year < 1900 || year > 2100 || month < 0 || month > 11 || day < 1 || day > 31) {
    return null;
  }
  const d = new Date(Date.UTC(year, month, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return d.toISOString().slice(0, 10);
}

export function extractDatesFromText(text) {
  if (!text) return [];
  const found = new Set();
  const sample = text.slice(0, 12000);

  for (const m of sample.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const iso = validIso(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (iso) found.add(iso);
  }
  for (const m of sample.matchAll(
    /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{4})\b/gi,
  )) {
    const iso = validIso(Number(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1]));
    if (iso) found.add(iso);
  }
  for (const m of sample.matchAll(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+(\d{4})\b/gi,
  )) {
    const iso = validIso(Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2]));
    if (iso) found.add(iso);
  }
  return [...found].sort();
}

export function extractMetaDate($, url = "") {
  const raw =
    $(
      'meta[property="article:modified_time"],meta[property="article:published_time"],meta[name="last-modified"],meta[name="date"],meta[name="pubdate"],meta[name="dcterms.date"],meta[name="citation_publication_date"]',
    )
      .first()
      .attr("content") || $("time[datetime]").first().attr("datetime");
  const match = raw?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const iso = validIso(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (iso) return iso;
  }
  const urlDate = url.match(/\/(\d{4})\/(\d{2})\/(\d{2})\//);
  if (urlDate) {
    const iso = validIso(Number(urlDate[1]), Number(urlDate[2]) - 1, Number(urlDate[3]));
    if (iso) return iso;
  }
  const clone = $.load($.html());
  clone("nav,header,footer,script,style,aside").remove();
  const headText = (
    clone("title,h1,h2,.release-date,.post-meta,.byline,.published,time,main,article,#content,body")
      .slice(0, 6)
      .toArray()
      .map((el) => clone(el).text())
      .join(" ") || ""
  )
    .replace(/\s+/g, " ")
    .slice(0, 1400);
  const dates = extractDatesFromText(headText);
  return dates[0] || null;
}

export function extractEffectiveDate(text) {
  if (!text) return null;
  const patterns = [
    /(?:effective(?:\s+(?:date|from|on|as\s+of))?|takes?\s+effect(?:\s+on)?|in\s+force\s+(?:from|as\s+of)|commenc(?:es|ing)\s+on)[:\s]+(\d{4}-\d{2}-\d{2})/i,
    /(?:effective(?:\s+(?:date|from|on|as\s+of))?|takes?\s+effect(?:\s+on)?|in\s+force\s+(?:from|as\s+of)|commenc(?:es|ing)\s+on)[:\s]+(\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{4})/i,
    /(?:effective(?:\s+(?:date|from|on|as\s+of))?|takes?\s+effect(?:\s+on)?|in\s+force\s+(?:from|as\s+of)|commenc(?:es|ing)\s+on)[:\s]+((?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{1,2},?\s+\d{4})/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const dates = extractDatesFromText(m[1]);
      if (dates.length) return dates[0];
    }
  }
  return null;
}

export function extractVersions(text) {
  if (!text) return [];
  const matches = text.match(/\bv?\d+\.\d+(?:\.\d+)?(?:-(?:alpha|beta|rc)\d*)?\b/gi) || [];
  return [...new Set(matches.slice(0, 12))];
}

export function analyzeTemporalStatus({ date, title = "", text = "", type = "" }, now = Date.now()) {
  const combined = `${title}\n${text.slice(0, 6000)}`;
  const effectiveDate = extractEffectiveDate(combined);
  const warnings = [];
  let status = "current";

  const effectiveMs = effectiveDate ? Date.parse(effectiveDate) : null;
  const docMs = date ? Date.parse(date) : null;

  const isArchive =
    type === "archive" ||
    /\b(superseded|retired|deprecated|repealed|obsolete|archived version|no longer in force|legacy version|end of life)\b/i.test(
      combined,
    );
  const isSuspended = /\b(suspended|moratorium|paused until|temporarily halted|stayed pending)\b/i.test(
    combined,
  );
  const isProposedFuture =
    (effectiveMs !== null && effectiveMs > now) ||
    (docMs !== null && docMs > now) ||
    /\b(proposed amendment|draft rule|scheduled to take effect|forthcoming change|pending legislation)\b/i.test(
      combined,
    );

  if (isArchive) {
    status = "superseded";
    warnings.push({
      code: "outdated",
      detail: "This source appears retired, superseded, or historical.",
    });
  } else if (isSuspended) {
    status = "suspended";
    warnings.push({
      code: "outdated",
      detail: "This source references a suspended or temporarily paused provision.",
    });
  } else if (isProposedFuture) {
    status = "pending";
    warnings.push({
      code: "outdated",
      detail: effectiveDate
        ? `Scheduled or future change (effective ${effectiveDate}). Verify current rules.`
        : "This source describes a proposed or future change not yet in force.",
    });
  }

  return {
    status,
    effectiveDate,
    versions: extractVersions(combined),
    warnings,
  };
}

export function passesFreshness(date, freshness, now = Date.now()) {
  if (!freshness) return true;
  if (!date) return false;
  const ms = Date.parse(date);
  if (!Number.isFinite(ms)) return false;
  const age = now - ms;
  return age >= 0 && age <= freshness.max_age_days * 86400000;
}
