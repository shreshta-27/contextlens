import { collection } from "../data/collection.js";
import { extractDocument, rankSlices, terms } from "../modules/core/extract.js";
import { passesFreshness } from "../modules/core/freshness.js";

export { terms };

export function extract(doc, $, warnings = []) {
  return extractDocument(doc, $, warnings);
}

function matches(queryWords, text) {
  const bag = new Set(terms(text));
  return queryWords.filter((word) => bag.has(word)).length;
}

export const documents = collection.map((doc) => extract(doc));

export function find({ query, role, freshness }, base, now = Date.now()) {
  const words = [...new Set(terms(query))];
  const candidates = [];
  for (const d of documents) {
    if (!passesFreshness(d.date, freshness, now)) continue;
    const hits = matches(words, d.site + " " + d.title + " " + d.text);
    if (!hits) continue;
    const fit = d.roles.includes(role?.toLowerCase());
    const trust = { reference: 0.95, article: 0.72, archive: 0.45 }[d.type];
    const score =
      hits * 3 +
      matches(words, d.site + " " + d.title) * 2 +
      Number(fit) * 5 +
      trust * 3;
    const reason = {
      reference: "First-party reference",
      article: "Developer article",
      archive: "Retired version",
    }[d.type];
    const why = (
      reason +
      (fit ? " · " + role + " match" : "") +
      " · " +
      hits +
      "/" +
      words.length +
      " terms"
    ).slice(0, 300);
    candidates.push({
      score,
      result: {
        title: d.title,
        date: d.date,
        url: base + "/sources/" + d.id,
        trust,
        why,
      },
    });
  }
  return candidates
    .sort(
      (a, b) => b.score - a.score || b.result.date.localeCompare(a.result.date),
    )
    .slice(0, 10)
    .map((item) => item.result);
}

export function outline(doc, query, role = null) {
  return rankSlices(doc, query, role);
}
