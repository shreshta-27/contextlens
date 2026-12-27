// Replay recorded search calls with a fixed first-result, first-passage reader.
import { readFile, writeFile } from "node:fs/promises";
import request from "supertest";
import { createApp } from "../app.js";
import { countTokens } from "../modules/core/extract.js";

const [tracePath, output, only] = process.argv.slice(2);
const trace = (await readFile(tracePath, "utf8")).trim().split(/\r?\n/).map(JSON.parse);
const cases = [
  ["02", [/explorer who gave/i, /Simon Fraser/i, /1776/], [/longest river located/i, /Fraser/i, /British Columbia/i], [/Harvard University year/i, /Harvard/i, /1636/]],
  ["04", [/Eiffel Tower Paris/i, /Gustave Eiffel/i], [/birth year.*Eiffel/i, /Gustave Eiffel/i, /1832/], [/Statue of Liberty dedication/i, /dedicat/i, /1886/]],
  ["07", [/Chandra X-ray Observatory NASA/i, /Chandrasekhar/i], [/birth year.*Chandra/i, /Chandrasekhar/i, /1910/], [/Spitzer Space Telescope NASA/i, /launch/i, /2003/]],
  ["08", [/Louvre glass/i, /Pei/i], [/birth year.*Louvre/i, /Pei/i, /1917/], [/Orsay officially/i, /open/i, /1986/]],
  ["09", [/Brooklyn Bridge original/i, /John.{0,20}Roebling/i], [/birth year.*Brooklyn/i, /John.{0,20}Roebling/i, /1806/], [/Golden Gate Bridge opening/i, /open/i, /1937/]],
  ["10", [/isolation of radium/i, /Marie/i, /1911/], [/radioactive elements woman/i, /Ir[eè]ne/i, /1935/], [/radioactive elements male/i, /Fr[eé]d[eé]ric/i, /1900/]],
  ["11", [/penicillin discovery Scottish/i, /Fleming/i, /1881/], [/penicillin medicine Berlin/i, /Chain/i, /1906/], [/penicillin medicine Adelaide/i, /Florey/i, /1898/]],
  ["12", [/Peace Prize Paris/i, /Passy/i, /1822/], [/Peace Prize Geneva/i, /Dunant/i, /1828/, /1901/], [/Committee of the Red Cross first/i, /Committee/i, /1917/]],
  ["13", [/transistor co-laureate later/i, /Bardeen/i, /1956/, /1972/], [/transistor effect physics Amoy/i, /Brattain/i, /1902/], [/transistor effect physics London/i, /Shockley/i, /1910/, /1956/]],
];
const api = request(createApp());
async function task([id, ...hops]) {
  const rows = [];
  for (const [pattern, ...facts] of hops) {
    const query = trace.find(r => r.ep === "find" && pattern.test(r.q))?.q;
    if (!query) throw Error("Missing query for " + pattern);
    const row = { query, tokens: 0, passed: false };
    async function call(path, args) {
      const res = await api.post(path).send({ contract: "agent-search/1", ...args });
      row.tokens += countTokens(res.text);
      if (res.status !== 200) throw Error(path + " " + res.status);
      return res.body;
    }
    try {
      const { results } = await call("/find", { query, role: null, freshness: null });
      row.candidates = results.map(r => r.title);
      if (!results.length) throw Error("No source");
      row.url = results[0].url;
      const { outline } = await call("/inspect", { query, url: row.url });
      if (!outline.length) throw Error("No passage");
      const { content } = await call("/open", { url: row.url, slice_id: outline[0].slice_id });
      row.content = content;
      row.missing = facts.filter(f => !f.test(content)).map(String);
      row.passed = !row.missing.length;
    } catch (err) { row.error = err.message; }
    rows.push(row);
  }
  return { id, rows, tokens: rows.reduce((n,r) => n+r.tokens,0) };
}
const report = [];
const queue = cases.filter(([id]) => !only || id === only);
async function worker() { while (queue.length) report.push(await task(queue.shift())); }
await Promise.all([worker(), worker()]);
await writeFile(output, JSON.stringify(report, null, 2));
for (const {id,rows,tokens} of report.sort((a,b) => a.id.localeCompare(b.id)))
  console.log(id, rows.filter(r => r.passed).length + "/3", tokens, rows.map(r => r.error || r.missing.join(" ")).join(" | "));
