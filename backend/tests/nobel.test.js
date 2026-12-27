import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../app.js";
import { createLiveReader } from "../modules/web/live.js";

test("a shared prize leads to independently openable facts for each recipient", async () => {
  const recipients = ["Ada Example", "Sam Example"].map((name, index) => ({
    id: String(index + 1), knownName: { en: name }, motivation: { en: "measuring diffraction" },
  }));
  const fetchPage = async url => {
    const data = url.includes("nobelPrizes?")
      ? { nobelPrizes: Array.from({ length: 8 }, (_, i) => ({
          awardYear: String(1970 + i),
          laureates: i ? [{ id: "77", motivation: { en: "other work" } }] : recipients,
        })) }
      : { ...recipients[Number(new URL(url).pathname.split("/").pop()) - 1],
          birth: { date: "1930-09-12", place: { city: { en: url.endsWith("/2") ? "Leiden" : "Lyon" } } },
          nobelPrizes: [{ categoryFullName: { en: "Nobel Prize in Physics" }, awardYear: "1970" }] };
    return { url, type: "application/json", body: JSON.stringify(data) };
  };
  const api = request(createApp(8787, createLiveReader(fetchPage)));
  const post = (op, args) => api.post("/" + op).send({ contract: "agent-search/1", ...args }).expect(200);
  const query = "Who shared the Nobel Physics prize for diffraction? Give their birth years.";
  const found = await post("find", { query, role: null, freshness: null });
  assert.equal(found.body.results.length, 2);
  const specific = await post("find", { query: "Leiden-born laureate of the Nobel Physics prize for diffraction", role: null, freshness: null });
  assert.deepEqual(specific.body.results.map(row => row.url), ["https://api.nobelprize.org/2.1/laureate/2"]);
  for (const { url, title } of found.body.results) {
    const inspection = await post("inspect", { query, url });
    const opened = await post("open", { url, slice_id: inspection.body.outline[0].slice_id });
    assert.ok(opened.body.content.includes(title));
    assert.match(opened.body.content, /1930.*1970/s);
  }
});
