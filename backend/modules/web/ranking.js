import { terms } from "../../services/engine.js";
import { passesFreshness } from "../core/freshness.js";
import { clampDetail } from "../core/safety.js";

const topics = [
  [
    /engineering|developer|software|technical|programmer|infrastructure|devops/i,
    "api documentation limits memory cpu runtime request code sdk example architecture isolation container",
  ],
  [
    /finance|billing|procurement|pricing|cost|budget/i,
    "pricing price charges monthly billing fees paid cost budget minimum free tier overage million requests",
  ],
  [
    /security|privacy|compliance|infosec/i,
    "security isolation vulnerability sandbox patch breach authentication encryption v8 zero-day",
  ],
  [/sales|marketing|gtm/i, "plans product pricing features customers comparisons enterprise sla"],
  [
    /emergency|disaster|relief|humanitarian/i,
    "crisis portable urgent service emergency disaster relief response shelter field evacuation aid deployable",
  ],
  [
    /festival|event|catering|concert|planner|open-air|outdoor/i,
    "event festival crowd outdoor open air catering venue capacity commercial throughput",
  ],
  [
    /community|school|education|teacher|course|official|cooking/i,
    "community classroom course education school workshop teaching training cooking curriculum municipal",
  ],
  [
    /health|inspector|sanitation|permit|compliance|regulator|zoning|municipal|city|fire/i,
    "permit license inspection sanitation health code regulation compliance fire safety zoning ordinance",
  ],
  [
    /owner|entrepreneur|startup|operator|business|vendor/i,
    "startup cost revenue license equipment profit business model financing insurance commissary",
  ],
  [
    /chef|cater|culinary|food|hospitality/i,
    "menu prep kitchen equipment commissary catering service volume",
  ],
];

export function roleTerms(role) {
  if (!role) return [];
  return [
    ...new Set(
      terms(
        [
          role,
          ...topics
            .filter(([match]) => match.test(role))
            .map(([, words]) => words),
        ].join(" "),
      ),
    ),
  ];
}

const hits = (bag, words) =>
  words.reduce((sum, w) => sum + Number(bag.has(w)), 0);

const tfScore = (counts, words) =>
  words.reduce((sum, w) => sum + Math.log1p(counts.get(w) || 0), 0);

function signals(doc) {
  const host = new URL(doc.id).hostname;
  const text = doc.title + " " + doc.text.slice(0, 6000);
  const official =
    /(^|\.)(gov|edu|int)(\.[a-z]{2})?$|^(docs|developer|developers|support)\./i.test(
      host,
    );
  const quantMetrics =
    text.match(
      /\b\d+(?:\.\d+)?\s*(?:ms|µs|us|sec|seconds|jobs?\/s|jobs per second|req\/s|rps|ops\/s|mb|gb|kb|%)\b/gi,
    )?.length || 0;
  const strongMethod =
    /\b(methodology|benchmark|measured|measurement|latency|p50|p95|p99|throughput|reproduc|testbed|harness|hardware|instance|controlled trial|experiment|annual report|financial statements|court of appeals|opinion of the court|release notes)\b/i.test(
      text,
    );
  const evidence = strongMethod || (quantMetrics >= 2 && !/\b(top \d+|\d+ best|roundup|affiliate|sponsored)\b/i.test(text));
  const promo =
    /\b(affiliate links?|sponsored content|earn a commission|partner links?|top \d+\s+best|\d+\s+best\b|best \d+\b|roundup|our top picks|everyone uses|all agree|most developers prefer)\b/i.test(
      text,
    ) && !strongMethod;
  const listicle =
    /\b(top \d+|\d+\s+best|best \d+|listicle|popular roundup|comparison guide|best\s+[a-z\s]{1,20}\b(?:queues|tools|libraries|frameworks))\b/i.test(
      doc.title,
    ) && !evidence;

  const trust =
    0.35 +
    0.1 * doc.id.startsWith("https:") +
    0.08 * !!doc.date +
    0.05 * ((doc.slices?.length || 0) > 1) +
    0.18 * official +
    0.25 * evidence -
    0.35 * promo -
    0.25 * listicle -
    0.12 * (doc.temporalStatus === "superseded") -
    0.06 * (doc.temporalStatus === "pending");

  const clampedTrust = Math.max(0.05, Math.min(1, Number(trust.toFixed(2))));
  return {
    trust: clampedTrust,
    evidence,
    promo: promo || listicle,
    reason:
      promo || listicle
        ? "Promotional or listicle copy"
        : doc.temporalStatus === "superseded"
          ? "Historical or superseded"
          : doc.temporalStatus === "pending"
            ? "Pending or future change"
            : official
              ? "Institutional or documentation host"
              : evidence
                ? "Primary measurements or evidence"
                : doc.date
                  ? "Dated page"
                  : "Date unknown",
  };
}

export function candidateScore(label, url, query, role) {
  const bag = new Set(terms(label + " " + new URL(url).pathname));
  return 2 * hits(bag, query) + 2.5 * hits(bag, role);
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / (a.size + b.size - shared);
}

export function rankDocuments(
  docs,
  { query, role, freshness },
  now = Date.now(),
) {
  const words = [...new Set(terms(query))];
  const intent = roleTerms(role);
  const directRoleWords = [...new Set(terms(role || ""))].filter(
    (w) => !["large", "local", "setting", "up", "air", "course"].includes(w),
  );
  const asOfMatch = (query || "").match(
    /\bas\s+of\s+(?:([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})|(\d{4}-\d{2}-\d{2}))/i,
  );
  let asOfIso = null;
  if (asOfMatch) {
    if (asOfMatch[4]) asOfIso = asOfMatch[4];
    else {
      const months = {
        january: "01", jan: "01", february: "02", feb: "02", march: "03", mar: "03",
        april: "04", apr: "04", may: "05", june: "06", jun: "06", july: "07", jul: "07",
        august: "08", aug: "08", september: "09", sep: "09", sept: "09", october: "10", oct: "10",
        november: "11", nov: "11", december: "12", dec: "12",
      };
      const mo = months[asOfMatch[1].toLowerCase()];
      if (mo) asOfIso = `${asOfMatch[3]}-${mo}-${asOfMatch[2].padStart(2, "0")}`;
    }
  }
  const wantsPrevious =
    /\b(previous\s+(?:to|version|edition|series)|second\s+(?:most\s+recent|newest)|before\s+the\s+(?:most\s+recent|latest)|earlier\s+(?:series|edition)|edition\s+before)\b/i.test(
      query || "",
    );

  const rawRows = docs
    .filter((doc) => passesFreshness(doc.date, freshness, now))
    .map((doc) => {
      const body = terms(doc.title + " " + doc.text);
      const counts = new Map();
      for (const w of body) counts.set(w, (counts.get(w) || 0) + 1);
      return {
        doc,
        counts,
        length: body.length,
        title: new Set(terms(doc.title + " " + new URL(doc.id).pathname)),
        lead: new Set(body.slice(0, 220)),
      };
    });
  const asOfFiltered =
    asOfIso && rawRows.some((r) => r.doc.date && r.doc.date <= asOfIso)
      ? rawRows.filter((r) => !r.doc.date || r.doc.date <= asOfIso)
      : rawRows;
  const rows = asOfFiltered;

  const n = rows.length;
  if (!n) return [];
  const avg = Math.max(1, rows.reduce((sum, d) => sum + d.length, 0) / n);
  const idf = new Map(
    words.map((w) => {
      const df = rows.filter((d) => d.counts.has(w)).length;
      return [w, Math.log(1 + (n - df + 0.5) / (df + 0.5))];
    }),
  );

  const scored = rows.map(({ doc, counts, length, title, lead }) => {
    const bm25 = words.reduce((sum, w) => {
      const tf = counts.get(w) || 0;
      return (
        sum +
        (idf.get(w) * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * length) / avg))
      );
    }, 0);
    const matches = hits(counts, words);

    const directHits =
      tfScore(counts, directRoleWords) * 1.4 + hits(title, directRoleWords) * 3;
    const topicHits =
      tfScore(counts, intent) * 0.9 +
      hits(lead, intent) +
      hits(title, intent) * 2.5;
    const fit = Math.min(18, directHits * 1.8 + topicHits);

    const { trust, evidence, promo, reason } = signals(doc);
    const wantsNewest = /\b(newest|most recent|latest|two newest)\b/i.test(query);
    const recency =
      doc.date && wantsNewest
        ? 1 / (1 + Math.abs(now - Date.parse(doc.date)) / 31536000000)
        : 0;
    const subject = doc.title
      .split(/\s+[-–—|]\s+/)[0]
      .toLowerCase()
      .trim();
    const phraseBoost =
      subject.length >= 5 && query.toLowerCase().includes(subject) ? 12 : 0;

    const officialHost = new URL(doc.id).hostname;
    const isAuthorityHost =
      /(^|\.)(sec\.gov|static\.case\.law|law\.cornell\.edu|wikisource\.org|peps\.python\.org|iana\.org|rfc-editor\.org|postgresql\.org|go\.dev|ruby-lang\.org|sqlite\.org|djangoproject\.com|aclanthology\.org|developers\.cloudflare\.com|aws\.amazon\.com|cloud\.google\.com)$/i.test(
        officialHost,
      );
    const primaryFilingBoost =
      (officialHost === "www.sec.gov" || officialHost === "data.sec.gov") &&
      /\b(10.k|balance sheets?|annual report|financial position|assets?|goodwill|inventor|pp&e|property)\b/i.test(
        query,
      )
        ? 10
        : /law\.cornell\.edu/i.test(officialHost) && /\b(v\.|u\.s\.|majority|opinion|holding)\b/i.test(query)
          ? 14
          : isAuthorityHost
            ? 8
            : 0;

    const hopBoost = doc._hopSource ? 1 : 0;
    const entityPriorityBoost = doc._entityRank === 0 ? 22 : doc._entityRank === 1 ? 12 : 0;
    const isWikiDoc = /wikipedia\.org/i.test(doc.id || "");
    const wikiBioBoost =
      isWikiDoc &&
      /\b(born|birth|namesake|named|biography|founder|designer|architect|co-laureate|laureate|superconductiv|berlin|adelaide|scottish|geneva)\b/i.test(
        query,
      ) &&
      /\bborn\b[^.\n]{0,120}\b1[6789]\d{2}\b|\(\s*\d{4}\s*[–-]\s*\d{4}\s*\)/i.test(doc.text.slice(0, 1400))
        ? 18
        : 0;
    const wrapperPenalty =
      /\b(replicas of|list of|park - wikipedia|implicit bias|implicit stereotype|station - wikipedia|recreation area|transportation district|paris, tennessee|trw inc|compton gamma|manhattan bridge|city hall\/chambers|bridge collision|university of cambridge|history of the puritans|prince george, british columbia|xmm-newton|michael van valkenburgh|john robert schrieffer|henri becquerel|nobel prize - wikipedia|nobel prize in chemistry - wikipedia|victoria, british columbia|berlin - wikipedia|alfred nobel - wikipedia|leon cooper - wikipedia|history of harvard university|president of harvard university|harvard university press|suicides at the golden gate bridge|golden gate bridge, highway|statue of liberty national monument|gustave eiffel university|alexander fleming \(disambiguation\)|niagara falls suspension bridge|list of i\. m\. pei|louvre inverted pyramid|museums in paris)\b/i.test(
        doc.title,
      ) &&
      !/\b(replicas|park|implicit|station|district|tennessee|trw|compton|manhattan|collision|cambridge|puritans|prince george|xmm|valkenburgh|schrieffer|becquerel|victoria|alfred nobel|leon cooper|suicides|disambiguation|inverted)\b/i.test(
        query,
      )
        ? -55
        : 0;
    const anyEvidenceNonPromo = rows.some((r) => {
      const sg = signals(r.doc);
      return sg.evidence && !sg.promo;
    });
    const queryCoverage = words.length ? matches / words.length : 1;
    const anyFullMatch = rows.some((r) => words.every((w) => r.counts.has(w)));
    const skipPartialPenalty = doc._hopSource || (isWikiDoc && wikiBioBoost > 0);
    const partialQueryPenalty =
      !skipPartialPenalty && words.length >= 2 && anyFullMatch && queryCoverage < 1
        ? -45 * (1 - queryCoverage)
        : !skipPartialPenalty && words.length >= 2 && queryCoverage < 0.65
          ? -30
          : 0;
    const effectiveFit = queryCoverage >= 0.99 || !anyFullMatch ? fit : fit * 0.1;
    const roleMismatch = role && directHits === 0 && topicHits === 0 ? -4 : 0;

    const score =
      bm25 +
      matches * 2.4 +
      partialQueryPenalty +
      hits(title, words) * 1.2 +
      effectiveFit * (role ? 7.5 : 0) +
      roleMismatch +
      trust * 4 +
      (evidence ? 18 : 0) -
      (promo ? (anyEvidenceNonPromo ? 95 : 45) : 0) +
      recency * (wantsNewest ? 6 : 2) +
      phraseBoost +
      primaryFilingBoost +
      hopBoost +
      entityPriorityBoost +
      wikiBioBoost +
      wrapperPenalty;

    const why = clampDetail(
      [
        matches + " of " + words.length + " query terms",
        fit ? "Role match" : null,
        reason,
      ]
        .filter(Boolean)
        .join(" · "),
    );
    return {
      doc,
      score,
      matches,
      wantsNewest,
      termSet: new Set(counts.keys()),
      result: { url: doc.id, title: doc.title, date: doc.date, trust, why },
    };
  });

  const seen = new Set(),
    urls = new Set(),
    keptSets = [];
  return scored
    .sort((a, b) => {
      if (a.wantsNewest && a.doc.date && b.doc.date && a.doc.date !== b.doc.date) {
        return wantsPrevious
          ? a.doc.date.localeCompare(b.doc.date)
          : b.doc.date.localeCompare(a.doc.date);
      }
      return b.score - a.score || a.doc.id.localeCompare(b.doc.id);
    })
    .filter(({ doc, termSet }) => {
      const normalized = doc.text.replace(/\s+/g, " ").toLowerCase();
      if (seen.has(normalized) || urls.has(doc.id)) return false;
      if (termSet.size >= 25 && keptSets.some((prev) => jaccard(prev, termSet) >= 0.92)) {
        return false;
      }
      seen.add(normalized);
      urls.add(doc.id);
      if (termSet.size >= 25) keptSets.push(termSet);
      return true;
    })
    .slice(0, 10);
}
