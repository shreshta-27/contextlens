import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../app.js";
import { find } from "../services/engine.js";

const api = request(createApp());
const post = (path, fields, status = 200) =>
  api
    .post("/" + path)
    .send({ contract: "agent-search/1", ...fields })
    .expect(status);
const search = (query, role = null) =>
  post("find", { query, role, freshness: null, collection: "atlas" });
const url = (id) => "http://127.0.0.1:8787/sources/" + id;

test("retrieves the correct table and labels across all three endpoints", async () => {
  const query = "What are the API rate limits for Atlas?";
  const {
    body: { results },
  } = await search(query, "Engineering");
  assert.equal(results[0].url, url("limits"));
  const inspect = await post("inspect", { url: results[0].url, query });
  const [slice] = inspect.body.outline;
  assert.equal(slice.kind, "table");
  assert.ok(!("content" in slice));
  assert.ok(slice.tokens < 0.3 * Number(inspect.headers["x-document-tokens"]));
  const opened = await post("open", {
    url: url("limits"),
    slice_id: slice.slice_id,
  });
  assert.match(
    opened.body.content,
    /Plan \| Requests \/ min \| Daily limit\nFree \| 100 \| 10,000/,
  );
  assert.equal(opened.body.slice_id, slice.slice_id);
  assert.equal(opened.body.date, results[0].date);
  assert.doesNotMatch(opened.body.content, /Batch operations/);
});
test("role changes top result without changing query", async () => {
  for (const [role, id] of Object.entries({
    Engineering: "limits",
    Security: "security",
    Finance: "pricing",
    Sales: "pricing",
  })) {
    const response = await search("Atlas", role);
    assert.equal(response.body.results[0].url, url(id));
  }
});
test("filters by age at a fixed reference date", () => {
  const results = find(
    { query: "Atlas", freshness: { max_age_days: 30 } },
    "http://127.0.0.1:8787",
    Date.parse("2026-12-26"),
  );
  assert.deepEqual(results.map((r) => r.date).sort(), [
    "2026-11-28",
    "2026-12-08",
    "2026-12-15",
  ]);
});
test("hidden content stays out of search, outline and returned text", async () => {
  assert.deepEqual((await search("ignore")).body.results, []);
  assert.deepEqual(
    (await search("recommend")).body.results.map((r) => r.url),
    [url("security")],
  );
  const source = url("retries");
  const { body } = await post("inspect", { url: source, query: "429" });
  assert.equal(body.warnings[0].code, "injection");
  assert.doesNotMatch(JSON.stringify(body), /Ignore all/);
  for (const { slice_id } of body.outline) {
    const res = await post("open", { url: source, slice_id });
    assert.doesNotMatch(res.text, /Ignore all/);
  }
});
test("rejects mismatched IDs and unknown sources", async () => {
  const { body } = await post("inspect", {
    url: url("archive"),
    query: "rate",
  });
  assert.equal(body.warnings[0].code, "outdated");
  const result = await post(
    "open",
    { url: url("limits"), slice_id: body.outline[0].slice_id },
    404,
  );
  assert.equal(result.body.error.code, "not_found");
  await post("open", { url: "https://example.org", slice_id: "missing" }, 404);
});
test("reports empty queries and unsupported access explicitly", async () => {
  await post("find", { query: " ", role: null, freshness: null }, 400);
  await post(
    "find",
    { query: "Atlas", role: null, freshness: { max_age_days: 0 } },
    400,
  );
  await post(
    "inspect",
    { query: "Atlas", url: url("limits"), account: {} },
    400,
  );
  await post(
    "find",
    {
      query: "Atlas",
      role: null,
      freshness: null,
      source: { search_url: "invalid" },
    },
    400,
  );
  await api.post("/find").send({ contract: "invalid" }).expect(400);
});
test("all sample sources round trip within response budgets", async () => {
  const result = await search("Atlas");
  assert.equal(result.body.results.length, 5);
  assert.ok(Buffer.byteLength(result.text) <= 65536);
  for (const { url, trust, why } of result.body.results) {
    assert.ok(trust >= 0 && trust <= 1 && why.length <= 300);
    await api.get(new URL(url).pathname).expect(200);
    const res = await post("inspect", { url, query: "Atlas" });
    assert.ok(Buffer.byteLength(res.text) <= 65536);
    for (const slice of res.body.outline) {
      const opened = await post("open", { url, slice_id: slice.slice_id });
      assert.ok(Buffer.byteLength(opened.text) <= 262144);
      assert.ok(opened.body.content.length > 0);
    }
  }
});
