import { load } from "cheerio";
import { extract } from "../../services/engine.js";

const concepts = [
  [/total current assets|inventor(?:y|ies) and current assets/i, "AssetsCurrent"],
  [/total assets/i, "Assets"],
  [/inventor(?:y|ies)/i, "InventoryNet"],
  [
    /property[,\s]+plant(?:[,\s]+(?:and|&))?\s+equipment|pp&e/i,
    "PropertyPlantAndEquipmentNet",
  ],
  [/goodwill/i, "Goodwill"],
  [/deferred tax(?:es| assets?)/i, "DeferredIncomeTaxAssetsNet"],
  [/cash and (?:cash equivalents|short[- ]term investments)/i, "CashAndCashEquivalentsAtCarryingValue"],
  [/short.term investments/i, "ShortTermInvestments"],
  [/total liabilities/i, "Liabilities"],
  [/accounts receivable/i, "AccountsReceivableNetCurrent"],
];

const sec = "https://data.sec.gov";
const secArchive = "https://www.sec.gov";
const lookupOrigin = "https://efts.sec.gov";

let secQueue = Promise.resolve();
let lastSecAt = 0;
async function secFetch(fetchPage, url, signal, origin) {
  const task = secQueue.then(async () => {
    const wait = Math.max(0, lastSecAt + 125 - Date.now());
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastSecAt = Date.now();
    try {
      return await fetchPage(url, signal, origin);
    } catch (err) {
      if ((err.status === 429 || err.status === 503) && !signal?.aborted) {
        await new Promise((r) => setTimeout(r, 650));
        lastSecAt = Date.now();
        return await fetchPage(url, signal, origin);
      }
      throw err;
    }
  });
  secQueue = task.catch(() => {});
  return task;
}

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

export function filingDocument(page, issuerHint = "") {
  if (!page.url.startsWith(sec + "/api/xbrl/companyconcept/")) return null;
  const data = JSON.parse(page.body);
  const rows = new Map();
  for (const fact of data.units?.USD || []) {
    if (fact.form !== "10-K" || fact.start || !Number.isFinite(fact.val)) continue;
    const lag = (Date.parse(fact.filed) - Date.parse(fact.end)) / 86400000;
    if (lag < 0 || lag > 180) continue;
    if (!rows.has(fact.end) || fact.filed < rows.get(fact.end).filed) {
      rows.set(fact.end, fact);
    }
  }
  if (!rows.size) return null;

  const title =
    data.entityName +
    (issuerHint && !data.entityName.toLowerCase().includes(issuerHint.toLowerCase())
      ? " (" + issuerHint.toUpperCase() + ")"
      : "") +
    " — " +
    data.label;

  const $ = load("<article></article>");
  const table = $("<table>").append($("<caption>").text(title));
  const thead = $("<thead>").append(
    $("<tr>").append(
      $("<th>").text("Fiscal Year"),
      $("<th>").text("Period End"),
      $("<th>").text("Amount (USD)"),
      $("<th>").text("Millions (USD)"),
      $("<th>").text("Filed"),
    ),
  );
  const tbody = $("<tbody>");
  for (const fact of [...rows.values()].sort((a, b) => b.end.localeCompare(a.end))) {
    const millions = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(
      fact.val / 1000000,
    );
    tbody.append(
      $("<tr>").append(
        $("<td>").text("FY" + fact.fy),
        $("<td>").text(fact.end),
        $("<td>").text("USD " + fact.val.toLocaleString("en-US")),
        $("<td>").text(millions + " million USD"),
        $("<td>").text(fact.filed),
      ),
    );
  }
  table.append(thead, tbody);
  $("article").append($("<h2>").text(title), table);

  const date = [...rows.values()].map((f) => f.filed).sort().at(-1);
  return extract({ id: page.url, title, date }, $);
}

function matchSubmission(pool, years) {
  for (let i = 0; i < (pool?.form?.length || 0); i++) {
    if (pool.form[i] !== "10-K") continue;
    const rd = pool.reportDate?.[i] || "";
    const fd = pool.filingDate?.[i] || "";
    if (!years.length || years.some((y) => rd.startsWith(y))) {
      return { accn: pool.accessionNumber[i], filed: fd, reportDate: rd };
    }
  }
  return null;
}

async function resolveBalanceSheetHtml(cik10, entityName, years, fetchPage, deadline) {
  const subResp = await secFetch(fetchPage, `${sec}/submissions/CIK${cik10}.json`, deadline, sec);
  const sub = JSON.parse(subResp.body);
  let hit = matchSubmission(sub.filings?.recent, years);
  if (!hit && sub.filings?.files?.length) {
    for (const f of sub.filings.files.slice(0, 3)) {
      const oldResp = await secFetch(fetchPage, `${sec}/submissions/${f.name}`, deadline, sec);
      hit = matchSubmission(JSON.parse(oldResp.body), years);
      if (hit) break;
    }
  }
  if (!hit) return null;

  const base = `${secArchive}/Archives/edgar/data/${Number(cik10)}/${hit.accn.replace(/-/g, "")}`;
  const sumResp = await secFetch(fetchPage, `${base}/FilingSummary.xml`, deadline, secArchive);
  const $sum = load(sumResp.body, { xmlMode: true });
  const bsReport = $sum("Report")
    .filter(
      (_, el) =>
        /balance sheet|financial position/i.test($sum(el).find("ShortName").text()) &&
        !/parenthetical/i.test($sum(el).find("ShortName").text()),
    )
    .first();
  const htmlFile = bsReport.find("HtmlFileName").text().trim();
  if (!htmlFile) return null;

  const reportUrl = `${base}/${htmlFile}`;
  const page = await secFetch(fetchPage, reportUrl, deadline, secArchive);
  const $ = load(page.body);
  $("td.pl, td").each((_, el) => {
    const t = $(el).text().replace(/\s+/g, " ").trim();
    if (/^Assets,\s*Current$/i.test(t)) $(el).text("Total current assets (Assets, Current)");
    else if (/^Inventory,\s*Net$/i.test(t)) $(el).text("Inventories (Inventory, Net)");
    else if (/^Liabilities,\s*Current$/i.test(t)) $(el).text("Total current liabilities (Liabilities, Current)");
  });
  const shortName = bsReport.find("ShortName").text().trim() || "Consolidated Balance Sheets";
  const title = `${entityName} — ${shortName} (Form 10-K, ${hit.reportDate})`;
  return extract({ id: reportUrl, title, date: hit.filed }, $);
}

export async function findFilings(query, fetchPage, deadline) {
  const tags = concepts.filter(([pattern]) => pattern.test(query)).map(([, tag]) => tag);
  const hasFilingCue =
    /\b10[- ]?k\b|balance sheets?|annual report|financial position/i.test(query) ||
    (tags.length > 0 &&
      /\b(fy\s*20\d{2}|20\d{2}|total current assets|cash and short[- ]term|inventor(?:y|ies)\b.*\bcurrent assets|goodwill|deferred tax|property[,\s]+plant)\b/i.test(
        query,
      ));
  if (!hasFilingCue) return [];

  const entities = query.match(/\b[A-Z][A-Za-z0-9.&-]*(?:\s+[A-Z][A-Za-z0-9.&-]*)*/g) || [];
  const names = entities.map((s) => clean(s)).filter((s) => s.length >= 2 && !/^(?:how|much|find|which|when|show|compare|retrieve|report|using|based|did|does)(?:\s+(?:much|many|did|does))?$/i.test(s));
  const issuer = names[0];
  if (!issuer) return [];

  const lookup = new URL("/LATEST/search-index", lookupOrigin);
  lookup.searchParams.set("keysTyped", issuer);
  const response = await secFetch(fetchPage, lookup.href, deadline, lookupOrigin);
  const hits = JSON.parse(response.body).hits?.hits || [];
  const match =
    hits.find((hit) => {
      const rawEntity = hit._source.entity || "";
      if (issuer.length <= 5 && rawEntity.toUpperCase().includes("(" + issuer.toUpperCase() + ")")) {
        return true;
      }
      const name = clean(rawEntity.split("(")[0].split("/")[0]);
      return name === issuer || name.startsWith(issuer + " ");
    });
  if (!match || !/^\d{1,10}$/.test(match._id)) return [];

  const id = match._id.padStart(10, "0");
  const entityLabel = (match._source.entity || issuer).split("(")[0].trim();
  const years = [...query.matchAll(/(?:fy\s*|\b)(20\d{2})\b/gi)].map((m) => m[1]);

  try {
    const bsDoc = await resolveBalanceSheetHtml(id, entityLabel, years, fetchPage, deadline);
    if (bsDoc) return [bsDoc];
  } catch {
    /* fall back to XBRL companyconcept if FilingSummary lookup fails */
  }

  if (!tags.length) return [];
  const docs = await Promise.allSettled(
    tags.map(async (tag) =>
      filingDocument(
        await fetchPage(
          sec + "/api/xbrl/companyconcept/CIK" + id + "/us-gaap/" + tag + ".json",
          deadline,
          sec,
        ),
        issuer,
      ),
    ),
  );
  return docs.flatMap((r) =>
    r.status === "fulfilled" &&
    r.value &&
    (!years.length || years.some((y) => r.value.slices.some((s) => s.content.includes(y))))
      ? [r.value]
      : [],
  );
}
