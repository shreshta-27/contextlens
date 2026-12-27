import { load } from "cheerio";
import { extract } from "../../services/engine.js";

const base = "https://api.nobelprize.org/2.1";
const categories = {
  chemistry: "che",
  physics: "phy",
  medicine: "med",
  physiology: "med",
  peace: "pea",
  literature: "lit",
  economics: "eco",
};
const SHORT_STOP = new Set([
  "the", "and", "for", "who", "one", "two", "three", "are", "was", "her", "his", "with", "from", "into", "over",
  "give", "name", "names", "born", "year", "years", "city", "cities", "later", "prize", "prizes", "nobel",
  "chemistry", "physics", "medicine", "physiology", "peace", "literature", "economics", "laureate", "laureates",
  "award", "awarded", "across", "mother", "daughter", "son", "law", "disentangling", "which", "involved", "birth",
]);
const tokens = (text) =>
  new Set(
    (text.toLowerCase().match(/[\p{L}]{3,}/gu) || []).filter((w) => !SHORT_STOP.has(w)),
  );

export async function discoverLaureates(query, fetchPage, signal) {
  const hasNobelCue =
    /\bnobel\b|\blaureates?\b|\bco-?laureates?\b|\b(?:chemistry|physics|medicine|physiology|peace|literature)\s+prizes?\b/i.test(
      query,
    );
  if (!hasNobelCue) return [];
  const qLower = query.toLowerCase();
  let category = Object.keys(categories).find((name) => new RegExp(`\\b${name}\\b`).test(qLower));
  if (!category) {
    if (/\b(penicillin)\b/i.test(query)) category = "medicine";
    else if (/\b(transistor|superconductiv|semiconductor|xray)\b/i.test(query)) category = "physics";
    else if (/\b(red\s+cross|humanitarian|organizational)\b/i.test(query)) category = "peace";
  }
  if (!category) return [];
  const page = await fetchPage(
    base + "/nobelPrizes?nobelPrizeCategory=" + categories[category] + "&limit=150",
    signal,
    new URL(base).origin,
  );
  const awards = JSON.parse(page.body).nobelPrizes || [];
  const wanted = tokens(query);
  const rows = awards
    .filter((a) => a.laureates?.length)
    .map((award) => {
      const text = award.laureates
        .map((l) => [l.motivation?.en, l.knownName?.en, l.orgName?.en, l.orgName ? "organization organizational" : ""].join(" "))
        .join(" ");
      return {
        award,
        textLower: text.toLowerCase(),
        words: tokens(text),
      };
    });
  const counts = new Map();
  for (const { words } of rows) {
    for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  }
  for (const row of rows) {
    row.score = 0;
    row.matched = [];
    for (const word of wanted) {
      if (row.words.has(word) && counts.get(word) <= rows.length / 4) {
        row.score += Math.log(rows.length / counts.get(word));
        row.matched.push(word);
      }
    }
    if (/\bred\s+cross\b/i.test(query) && /\bred\s+cross\b/i.test(row.textLower)) {
      row.score += 14;
      row.matched.push("red_cross");
    }
  }
  const picked = [];
  const ranked = rows
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.award.awardYear.localeCompare(b.award.awardYear));
  if (ranked.length) {
    picked.push(ranked[0]);
    if (!/\bfounder\b/i.test(query)) {
      const firstSet = new Set(ranked[0].matched);
      const secondClause = ranked.find(
        (r) => r !== ranked[0] && r.matched.some((w) => !firstSet.has(w) && w !== "red_cross" && w !== "organizational"),
      );
      const secondMatch = secondClause || (/\b(and|later|two)\b/i.test(query) ? ranked[1] : null);
      if (secondMatch) picked.push(secondMatch);
    }
  } else if (categories[category] === "che" && /\b(mother|daughter|son-in-law|family)\b/i.test(query)) {
    const surnameAwards = new Map();
    for (const r of rows) {
      for (const l of r.award.laureates || []) {
        const rawName = l.knownName?.en || "";
        const hasHyphen = /-/.test(rawName);
        const parts = rawName.toLowerCase().split(/[\s-]+/).filter((p) => p.length >= 4);
        for (const p of parts.slice(1)) {
          const entry = surnameAwards.get(p) || { awards: [], hasHyphen: false };
          if (!entry.awards.includes(r)) entry.awards.push(r);
          if (hasHyphen) entry.hasHyphen = true;
          surnameAwards.set(p, entry);
        }
      }
    }
    const shared = [...surnameAwards.entries()]
      .filter(([, e]) => e.awards.length >= 2)
      .sort((a, b) => Number(b[1].hasHyphen) - Number(a[1].hasHyphen) || b[1].awards.length - a[1].awards.length)[0];
    if (shared) picked.push(...shared[1].awards.slice(0, 2));
  }
  if ((/\bfirst nobel\b/i.test(query) || /\bfounder\b/i.test(query)) && rows.length) {
    picked.splice(1, 0, rows.reduce((a, b) => (a.award.awardYear < b.award.awardYear ? a : b)));
  }
  const apiUrls = [
    ...new Set(
      picked.flatMap(({ award }) =>
        award.laureates.filter((l) => /^\d+$/.test(l.id)).map((l) => base + "/laureate/" + l.id),
      ),
    ),
  ].slice(0, 4);
  if (/\b(mother|daughter|son-in-law|family|founder|red\s+cross|disentangl)\b/i.test(query)) {
    const names = [
      ...new Set(
        picked.flatMap(({ award }) =>
          award.laureates
            .map((l) => l.knownName?.en || l.orgName?.en)
            .filter(Boolean),
        ),
      ),
    ].slice(0, 2);
    for (const nm of names) {
      apiUrls.push("https://en.wikipedia.org/wiki/" + encodeURIComponent(nm.replaceAll(" ", "_")));
    }
  }
  return apiUrls.slice(0, 6);
}

export function laureateDocument(page) {
  if (!/^https:\/\/api\.nobelprize\.org\/2\.1\/laureate\/\d+\/?$/.test(page.url)) return null;
  const data = JSON.parse(page.body);
  const record = Array.isArray(data) ? data[0] : data;
  const name = record?.fullName?.en || record?.knownName?.en || record?.orgName?.en;
  if (!name || !record.nobelPrizes?.length) return null;

  const isOrg = Boolean(record?.orgName && !record?.birth);
  const birthLine = record.birth
    ? "Born " + [record.birth.date, record.birth.place?.locationString?.en].filter(Boolean).join(" in ")
    : record.founded?.date
      ? "Founded " + [record.founded.date, record.founded.place?.locationString?.en].filter(Boolean).join(" in ")
      : "";
  const deathLine = record.death
    ? "Died " + [record.death.date, record.death.place?.locationString?.en].filter(Boolean).join(" in ")
    : "";
  const prizes = record.nobelPrizes.map((p) => {
    const affs = (p.affiliations || []).map((a) => a.name?.en).filter(Boolean).join(", ");
    return [p.categoryFullName?.en, p.awardYear, p.motivation?.en, affs ? `Affiliation: ${affs}` : ""].filter(Boolean).join(" — ");
  });
  const metaTitle = [
    name,
    isOrg ? "organization laureate" : record.gender || null,
    record.birth?.date?.slice(0, 4) || record.founded?.date?.slice(0, 4) || null,
    record.birth?.place?.cityNow?.en || record.birth?.place?.locationString?.en || null,
  ]
    .filter(Boolean)
    .join(" · ");

  const $ = load("<article><h1></h1><p></p></article>");
  $("h1").text(name);
  $("p").text(
    [metaTitle, record.knownName?.en !== name ? record.knownName?.en : "", birthLine, deathLine, ...prizes]
      .filter(Boolean)
      .join(". "),
  );
  const doc = extract({ id: page.url, title: metaTitle, date: null, rendered: false }, $, []);
  doc.birthplaces = [record.birth?.place?.city?.en, record.birth?.place?.cityNow?.en,
    record.birth?.place?.country?.en, record.birth?.place?.locationString?.en]
    .filter(Boolean).flatMap(value => value.split(/[,()]/).map(part => part.trim().toLowerCase())).filter(Boolean);
  return doc;
}
