import { load } from "cheerio";
import { extract } from "../../services/engine.js";

// Standard US GAAP instant concepts. The SEC supplies all issuers, periods and values.
const concepts = [
  [/total current assets|inventor(?:y|ies) and current assets/i, "AssetsCurrent"],
  [/total assets/i, "Assets"],
  [/inventor(?:y|ies)/i, "InventoryNet"],
  [
    /property,? plant,? and equipment|property,? plant (?:and|&) equipment/i,
    "PropertyPlantAndEquipmentNet",
  ],
  [/goodwill/i, "Goodwill"],
  [/deferred tax(?:es| assets?)/i, "DeferredIncomeTaxAssetsNet"],
  [/cash and cash equivalents/i, "CashAndCashEquivalentsAtCarryingValue"],
  [/short.term investments/i, "ShortTermInvestments"],
  [/total liabilities/i, "Liabilities"],
  [/accounts receivable/i, "AccountsReceivableNetCurrent"],
];

const sec = "https://data.sec.gov";
const lookupOrigin = "https://efts.sec.gov";

const STOP_WORDS =
  /\b(the|corporation|company|co|inc|corp|ltd|llc|fy\d{2,4}|form|10-k|10k|annual|report|balance|sheets?|consolidated|statements?|financial|position|asset|assets|side|line|note|carrying|amount|face|from|per|use|according|what|in|on|at|as|of|and|or|to|for|give|answer|millions?|dollars?|two|years?|separately|subtotal|combined|goodwill|deferred|tax|taxes|cash|equivalents|short|term|investments?|inventory|inventories|merchandise|property|plant|equipment|net|total|current|liabilities?|january|february|march|april|may|june|july|august|september|october|november|december)\b/gi;

const clean = (name) =>
  name
    .toLowerCase()
    .replace(/['’]s\b/g, " ")
    .replace(/[^\w ]/g, " ")
    .replace(STOP_WORDS, " ")
    .replace(/\b\d{1,4}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function filingDocument(page) {
  if (!page.url.startsWith(sec + "/api/xbrl/companyconcept/")) return null;
  const data = JSON.parse(page.body);
  const rows = new Map();
  for (const fact of data.units?.USD || []) {
    if (fact.form !== "10-K" || fact.start || !Number.isFinite(fact.val)) continue;
    // Select annual period-end balances as first reported for that fiscal year.
    const lag = (Date.parse(fact.filed) - Date.parse(fact.end)) / 86400000;
    if (lag < 0 || lag > 180) continue;
    if (!rows.has(fact.end) || fact.filed < rows.get(fact.end).filed) {
      rows.set(fact.end, fact);
    }
  }
  if (!rows.size) return null;
  const title = data.entityName + " — " + data.label;
  const $ = load("<article></article>");
  for (const fact of [...rows.values()].sort((a, b) => b.end.localeCompare(a.end))) {
    const heading = data.label + " · FY" + fact.fy + " · " + fact.end;
    const millions = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(
      fact.val / 1000000,
    );
    const text =
      data.entityName +
      " reported " +
      data.label +
      " of USD " +
      fact.val.toLocaleString("en-US") +
      " (" +
      millions +
      " million USD) as of " +
      fact.end +
      ". Form 10-K filed " +
      fact.filed +
      ", accession " +
      fact.accn +
      ".";
    $("article").append($("<h2>").text(heading), $("<p>").text(text));
  }
  const date = [...rows.values()].map((f) => f.filed).sort().at(-1);
  return extract({ id: page.url, title, date }, $);
}

export async function findFilings(query, fetchPage, deadline) {
  if (!/\b10.k\b|balance sheets?|annual report|financial position/i.test(query)) return [];
  const tags = concepts.filter(([pattern]) => pattern.test(query)).map(([, tag]) => tag);
  if (!tags.length) return [];

  const entities = query.match(/\b[A-Z][A-Za-z0-9.&-]*(?:\s+[A-Z][A-Za-z0-9.&-]*)*/g) || [];
  const names = entities.map((s) => clean(s)).filter((s) => s.length >= 2);
  const issuer = names[0];
  if (!issuer) return [];

  const lookup = new URL("/LATEST/search-index", lookupOrigin);
  lookup.searchParams.set("keysTyped", issuer);
  const response = await fetchPage(lookup.href, deadline, lookupOrigin);
  const hits = JSON.parse(response.body).hits?.hits || [];
  const match =
    hits.find((hit) => {
      const rawEntity = hit._source.entity || "";
      if (issuer.length <= 5 && rawEntity.toUpperCase().includes("(" + issuer.toUpperCase() + ")")) {
        return true;
      }
      const name = clean(rawEntity.split("(")[0].split("/")[0]);
      return name === issuer || name.startsWith(issuer + " ");
    }) || hits[0];
  if (!match || !/^\d{1,10}$/.test(match._id)) return [];

  const id = match._id.padStart(10, "0");
  const years = [...query.matchAll(/\b(20\d{2})\b/g)].map((m) => m[1]);
  const docs = await Promise.allSettled(
    tags.map(async (tag) =>
      filingDocument(
        await fetchPage(
          sec + "/api/xbrl/companyconcept/CIK" + id + "/us-gaap/" + tag + ".json",
          deadline,
          sec,
        ),
      ),
    ),
  );
  return docs.flatMap((r) =>
    r.status === "fulfilled" &&
    r.value &&
    (!years.length || years.some((y) => r.value.slices.some((s) => s.title.includes(y))))
      ? [r.value]
      : [],
  );
}
