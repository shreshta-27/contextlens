import { terms } from "../../services/engine.js";
import { passesFreshness } from "../core/freshness.js";
import { clampDetail } from "../core/safety.js";
const topics = [
  [
    /engineering|developer|software|technical|programmer/i,
    "api documentation limits memory cpu runtime request code sdk example",
  ],
  [
    /finance|billing|procurement/i,
    "pricing price charges monthly billing fees paid cost budget",
  ],
  [
    /security|privacy|compliance/i,
    "security isolation vulnerability sandbox patch breach authentication encryption",
  ],
  [/sales|marketing/i, "plans product pricing features customers comparisons"],
  [
    /emergency|disaster|relief|humanitarian/i,
    "emergency disaster relief response shelter field evacuation aid",
  ],
  [
    /festival|event|catering|concert/i,
    "event festival crowd outdoor catering venue capacity",
  ],
  [
    /community|school|education|teacher|course/i,
    "community classroom course education school workshop teaching training",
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
export function candidateScore(label, url, query, role) {
  const bag = new Set(terms(label + " " + new URL(url).pathname));
  return 2 * hits(bag, query) + 1.6 * hits(bag, role);
}
function signals(doc) {
  const host = new URL(doc.id).hostname;
  const text = doc.title + " " + doc.text.slice(0, 5000);
  const official =
    /(^|\.)(gov|edu|int)(\.[a-z]{2})?$|^(docs|developer|developers|support)\./i.test(
      host,
    );
  const evidence =
    /\b(methodology|measurements?|measured|experiment|annual report|financial statements|court of appeals|opinion of the court|release notes)\b/i.test(
      text,
    );
  const promo =
    /\b(affiliate links?|sponsored content|earn a commission|partner links?)\b/i.test(
      text,
    );
  const trust =
    0.35 +
    0.1 * doc.id.startsWith("https:") +
    0.08 * !!doc.date +
    0.05 * ((doc.slices?.length || 0) > 1) +
    0.18 * official +
    0.16 * evidence -
    0.28 * promo -
    0.12 * (doc.temporalStatus === "superseded") -
    0.06 * (doc.temporalStatus === "pending");
  const clampedTrust = Math.max(0.05, Math.min(1, Number(trust.toFixed(2))));
  return {
    trust: clampedTrust,
    reason: promo
      ? "Promotional disclosure"
      : doc.temporalStatus === "superseded"
        ? "Historical or superseded"
        : doc.temporalStatus === "pending"
          ? "Pending or future change"
          : official
            ? "Institutional or documentation host"
            : evidence
              ? "Evidence or methods mentioned"
              : doc.date
                ? "Dated page"
                : "Date unknown",
  };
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
  const words = [...new Set(terms(query))],
    intent = roleTerms(role);
  const rows = docs
    .filter((doc) => passesFreshness(doc.date, freshness, now))
    .map((doc) => {
      const body = terms(doc.title + " " + doc.text),
        counts = new Map();
      for (const w of body) counts.set(w, (counts.get(w) || 0) + 1);
      return {
        doc,
        counts,
        length: body.length,
        title: new Set(terms(doc.title + " " + new URL(doc.id).pathname)),
        lead: new Set(body.slice(0, 180)),
      };
    });
  const n = rows.length;
  if (!n) return [];
  const avg = Math.max(1, rows.reduce((sum, d) => sum + d.length, 0) / n);
  const idf = new Map(
    words.map((w) => {
      const df = rows.filter((d) => d.counts.has(w)).length;
      return [w, Math.log(1 + (n - df + 0.5) / (df + 0.5))];
    }),
  );
  // BM25 with k1=1.2 and b=0.75, plus independent title and role boosts.
  const scored = rows.map(({ doc, counts, length, title, lead }) => {
    const bm25 = words.reduce((sum, w) => {
      const tf = counts.get(w) || 0;
      return (
        sum +
        (idf.get(w) * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * length) / avg))
      );
    }, 0);
    const matches = hits(counts, words);
    const fit = Math.min(5, hits(lead, intent) + hits(title, intent) * 2);
    const { trust, reason } = signals(doc);
    const recency =
      doc.date && /\b(newest|current|latest|recent)\b/i.test(query)
        ? 1 / (1 + Math.abs(now - Date.parse(doc.date)) / 31536000000)
        : 0;
    const subject = doc.title
      .split(/\s+[-–—|]\s+/)[0]
      .toLowerCase()
      .trim();
    const phraseBoost =
      subject.length >= 5 && query.toLowerCase().includes(subject) ? 3 : 0;
    const score =
      bm25 +
      matches * 1.3 +
      hits(title, words) * 1.2 +
      fit * 1.5 +
      trust * 3 +
      recency * 2 +
      phraseBoost;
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
      termSet: new Set(counts.keys()),
      result: { url: doc.id, title: doc.title, date: doc.date, trust, why },
    };
  });
  const seen = new Set(),
    urls = new Set(),
    keptSets = [];
  return scored
    .sort((a, b) => b.score - a.score || a.doc.id.localeCompare(b.doc.id))
    .filter(({ doc, termSet }) => {
      const normalized = doc.text.replace(/\s+/g, " ").toLowerCase();
      if (seen.has(normalized) || urls.has(doc.id)) return false;
      // Collapse near-duplicate pages (same substantial body with minor wrapper changes).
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
