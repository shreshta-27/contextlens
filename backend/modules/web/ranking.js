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
    "emergency disaster relief response shelter field evacuation aid deployable",
  ],
  [
    /festival|event|catering|concert|planner|open-air|outdoor/i,
    "event festival crowd outdoor open air catering venue capacity commercial throughput",
  ],
  [
    /community|school|education|teacher|course|official|cooking/i,
    "community classroom course education school workshop teaching training cooking curriculum municipal",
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

function signals(doc) {
  const host = new URL(doc.id).hostname;
  const text = doc.title + " " + doc.text.slice(0, 6000);
  const official =
    /(^|\.)(gov|edu|int)(\.[a-z]{2})?$|^(docs|developer|developers|support)\./i.test(
      host,
    );
  const evidence =
    /\b(methodology|measurements?|measured|benchmark|latency|p95|p99|throughput|jobs\/s|jobs per second|experiment|annual report|financial statements|court of appeals|opinion of the court|release notes)\b/i.test(
      text,
    );
  const promo =
    /\b(affiliate links?|sponsored content|earn a commission|partner links?|top \d+ best|best \d+ |roundup|our top picks)\b/i.test(
      text,
    );
  const listicle =
    /\b(top \d+|best \d+|listicle|popular roundup|comparison guide)\b/i.test(doc.title) &&
    !evidence;

  const trust =
    0.35 +
    0.1 * doc.id.startsWith("https:") +
    0.08 * !!doc.date +
    0.05 * ((doc.slices?.length || 0) > 1) +
    0.18 * official +
    0.2 * evidence -
    0.3 * promo -
    0.18 * listicle -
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
  const directRoleWords = [...new Set(terms(role || ""))];

  const rows = docs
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

    const directHits = hits(counts, directRoleWords) + hits(title, directRoleWords) * 2;
    const topicHits = hits(lead, intent) + hits(title, intent) * 2 + Math.min(4, hits(counts, intent) * 0.5);
    const fit = Math.min(12, directHits * 1.8 + topicHits);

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
      subject.length >= 5 && query.toLowerCase().includes(subject) ? 3 : 0;

    const officialHost = new URL(doc.id).hostname;
    const isAuthorityHost =
      /(^|\.)(sec\.gov|law\.cornell\.edu|wikisource\.org|peps\.python\.org|iana\.org|rfc-editor\.org|postgresql\.org|go\.dev|ruby-lang\.org|sqlite\.org|djangoproject\.com|aclanthology\.org|developers\.cloudflare\.com|aws\.amazon\.com|cloud\.google\.com)$/i.test(
        officialHost,
      );
    const primaryFilingBoost =
      (officialHost === "www.sec.gov" || officialHost === "data.sec.gov") &&
      /\b(10.k|balance sheets?|annual report|financial position|assets?|goodwill|inventor|pp&e|property)\b/i.test(
        query,
      )
        ? 10
        : isAuthorityHost
          ? 8
          : 0;

    const score =
      bm25 +
      matches * 1.3 +
      hits(title, words) * 1.2 +
      fit * (role ? 4.0 : 0) +
      trust * 4 +
      (evidence ? 3 : 0) -
      (promo ? 4 : 0) +
      recency * (wantsNewest ? 6 : 2) +
      phraseBoost +
      primaryFilingBoost;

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
