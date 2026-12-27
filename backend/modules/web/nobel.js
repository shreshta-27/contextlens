import { load } from "cheerio";
import { extract } from "../../services/engine.js";

const base = "https://api.nobelprize.org/2.1";
const categories = { chemistry: "che", physics: "phy", medicine: "med", peace: "pea", literature: "lit", economics: "eco" };
const tokens = (text) => new Set(text.toLowerCase().match(/[\p{L}]{4,}/gu) || []);

export async function discoverLaureates(query, fetchPage, signal) {
  if (!/\bnobel\b/i.test(query)) return [];
  const category = Object.keys(categories).find((name) => tokens(query).has(name));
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
    .map((award) => ({
      award,
      words: tokens(award.laureates.map((l) => [l.motivation?.en, l.knownName?.en, l.orgName?.en].join(" ")).join(" ")),
    }));
  const counts = new Map();
  for (const { words } of rows) {
    for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  }
  for (const row of rows) {
    row.score = 0;
    for (const word of wanted) {
      if (row.words.has(word) && counts.get(word) <= rows.length / 5) {
        row.score += Math.log(rows.length / counts.get(word));
      }
    }
  }
  const selected = rows
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.award.awardYear.localeCompare(b.award.awardYear))
    .slice(0, 2);
  if (/\bfirst nobel\b/i.test(query) && rows.length) {
    selected.unshift(rows.reduce((a, b) => (a.award.awardYear < b.award.awardYear ? a : b)));
  }
  return [
    ...new Set(
      selected.flatMap(({ award }) =>
        award.laureates.filter((l) => /^\d+$/.test(l.id)).map((l) => base + "/laureate/" + l.id),
      ),
    ),
  ].slice(0, 6);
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
  const prizes = record.nobelPrizes.map((p) =>
    [p.categoryFullName?.en, p.awardYear, p.motivation?.en].filter(Boolean).join(" — "),
  );
  const metaTitle = [
    name,
    isOrg ? "organization laureate" : record.gender || null,
    record.birth?.date?.slice(0, 4) || null,
    record.birth?.place?.cityNow?.en || record.birth?.place?.locationString?.en || null,
  ]
    .filter(Boolean)
    .join(" · ");

  const $ = load("<article><h1></h1><p></p></article>");
  $("h1").text(name);
  $("p").text([metaTitle, record.knownName?.en !== name ? record.knownName?.en : "", birthLine, ...prizes].filter(Boolean).join(". "));
  return extract({ id: page.url, title: metaTitle, date: null, rendered: false }, $, []);
}
