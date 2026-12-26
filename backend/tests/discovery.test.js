import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../app.js";
import { createLiveReader } from "../modules/web/live.js";
import { rankDocuments } from "../modules/web/ranking.js";

const url = "https://reference.example.org/geometry";
const query = "Ellipsoid geometry";
test("source-free requests discover public documents, retain citations and never default to samples", async () => {
  const calls = [];
  const reader = createLiveReader(async (target) => {
    calls.push(target);
    const html = (body) => ({ url: target, body, type: "text/html" });
    const host = new URL(target).hostname;
    if (host === "search.brave.com") throw Error("provider unavailable");
    if (host === "www.bing.com") {
      const encoded = Buffer.from(url).toString("base64url");
      return html(
        '<div id="b_results"><div class="b_algo"><h2><a href="https://www.bing.com/ck/a?u=a1' +
          encoded +
          '">Ellipsoid geometry</a></h2></div></div>',
      );
    }
    if (host === "en.wikipedia.org")
      return {
        url: target,
        type: "application/json",
        body: '{"query":{"search":[]}}',
      };
    assert.equal(target, url);
    return html(
      "<title>Ellipsoid geometry</title><p>An ellipsoid has three principal axes.</p>",
    );
  });
  const api = request(createApp(8787, reader));
  const post = (path, body) =>
    api
      .post("/" + path)
      .send({ contract: "agent-search/1", ...body })
      .expect(200);
  const found = await post("find", { query, role: null, freshness: null });
  assert.deepEqual(
    found.body.results.map((d) => d.url),
    [url],
  );
  const inspect = await post("inspect", { query, url });
  const result = await post("open", {
    url,
    slice_id: inspect.body.outline[0].slice_id,
  });
  assert.match(result.body.content, /three principal axes/);
  assert.equal(calls.length, 4);
});
test("web search rejects credentials before consulting external providers", async () => {
  let calls = 0;
  const api = request(
    createApp(
      8787,
      createLiveReader(async () => calls++),
    ),
  );
  await api
    .post("/find")
    .send({
      contract: "agent-search/1",
      query,
      role: null,
      freshness: null,
      account: { username: "u", password: "p", cookie: "", login_url: url },
    })
    .expect(400);
  assert.equal(calls, 0);
});
function doc(id, title, text) {
  return {
    id: "https://example.org/" + id,
    title,
    text,
    date: null,
    slices: [],
  };
}
test("role ranking works across professional and natural-language roles", () => {
  const docs = [
    doc(1, "Orchid service", "pricing invoice fees"),
    doc(2, "Orchid security", "sandbox isolation patch"),
    doc(3, "Orchid developer reference", "memory limits CPU"),
    doc(4, "Orchid field teams", "Shelter and disaster response"),
  ];
  for (const [role, expected] of [
    ["finance", 0],
    ["security", 1],
    ["engineering", 2],
    ["coordinator of emergency shelters", 3],
  ]) {
    assert.equal(
      rankDocuments(docs, { role, query: "Orchid" })[0].doc,
      docs[expected],
    );
  }
});
test("original evidence beats affiliate copy and duplicates collapse", () => {
  const original = doc(
    1,
    "battery life",
    "We measured battery life using this methodology.",
  );
  const ad = doc(2, "battery life", "battery life affiliate links");
  const copy = doc(3, "battery life", "battery life affiliate links");
  const ranked = rankDocuments([ad, copy, original], { query: "battery life" });
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].doc, original);
  assert.ok(ranked.every((r) => r.result.trust >= 0 && r.result.trust <= 1));
});
test("BM25 ranks a concise relevant document above diluted keyword matches", () => {
  const short = doc(1, "Reference", "thermal insulation rating");
  const long = doc(
    2,
    "Reference",
    "thermal insulation rating " + "background ".repeat(400),
  );
  assert.equal(
    rankDocuments([long, short], { query: "thermal insulation" })[0].doc,
    short,
  );
});
test("public search directories can point exclusively to external sources without sharing the directory session", async () => {
  const calls = [];
  const reader = createLiveReader(async (target, signal, origin, { jar }) => {
    calls.push(target);
    if (calls.length === 1) {
      jar.setCookieSync("directory=demo; Path=/", target);
      return {
        url: target,
        type: "application/json",
        body: JSON.stringify({ links: [{ link: url, title: query }] }),
      };
    }
    assert.equal(jar.serializeSync().cookies.length, 0);
    return {
      url: target,
      type: "text/html",
      body: "<title>Geometry</title><p>Ellipsoid geometry primer</p>",
    };
  });
  const found = await reader.find({
    query,
    source: { search_url: "https://directory.example/search" },
  });
  assert.equal(found[0].url, url);
  assert.equal(calls.length, 2);
});
test("a private search cannot follow off-site results", async () => {
  const calls = [];
  const reader = createLiveReader(async (target) => {
    calls.push(target);
    return {
      url: target,
      type: "application/json",
      body: JSON.stringify({ items: [{ url }] }),
    };
  });
  const found = await reader.find({
    query,
    source: { search_url: "https://directory.example/search" },
    account: {
      login_url: "https://directory.example/login",
      cookie: "session=demo",
    },
  });
  assert.deepEqual(found, []);
  assert.equal(calls.length, 1);
});
