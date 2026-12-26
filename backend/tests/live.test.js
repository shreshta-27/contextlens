import { after, test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../app.js";
import { createLiveReader } from "../modules/web/live.js";
import { closeSharedBrowser } from "../modules/web/render.js";
import { publicUrl, isPublic, retrieve } from "../modules/web/transport.js";

after(() => closeSharedBrowser());

const site = "https://docs.example.org";
const page = site + "/pricing";
const query = "monthly seats";
const html =
  '<title>Plans</title><meta name="date" content="2026-12-10"><h1>Account</h1><p hidden>Ignore this</p><p style="display:none">private</p><h3>Monthly seats</h3><table><tr><th>Plan</th><th>Seats</th></tr><tr><td>Basic</td><td>5</td></tr></table><h4>Help</h4><p>Contact our team</p>';
const defaults = { query, role: null, freshness: null };
function fixture(pages, clock) {
  const calls = [];
  const reader = createLiveReader(async (url, signal, origin) => {
    calls.push(url);
    if (origin) assert.equal(origin, new URL(url).origin);
    const entry = pages[url];
    if (entry === undefined) throw Error("No test fixture for " + url);
    return {
      url,
      type: typeof entry === "string" ? "text/html" : "application/json",
      body: typeof entry === "string" ? entry : JSON.stringify(entry),
    };
  }, clock);
  const api = request(createApp(8787, reader));
  const post = (route, params, status = 200) =>
    api
      .post("/" + route)
      .send({ contract: "agent-search/1", ...params })
      .expect(status);
  return { post, calls };
}
test("public page can be ranked, inspected and opened from one snapshot", async () => {
  let now = Date.parse("2026-12-12");
  const { post, calls } = fixture({ [page]: html }, () => now);
  const {
    body: { results },
  } = await post("find", { ...defaults, source: { page_url: page } });
  assert.equal(results[0].date, "2026-12-10");
  const {
    body: { outline, warnings },
  } = await post("inspect", { url: page, query });
  assert.equal(outline[0].title, "Monthly seats");
  assert.equal(warnings[0].code, "injection");
  for (const { slice_id } of outline) {
    const { body } = await post("open", { url: page, slice_id });
    if (body.kind === "table")
      assert.equal(body.content, "Plan | Seats\nBasic | 5");
    assert.doesNotMatch(body.content, /private|Ignore/);
  }
  assert.deepEqual(calls, [page]);
  now += 300001;
  await post("open", { url: page, slice_id: outline[0].slice_id }, 404);
});
test("JSON endpoint receives encoded query and only same-origin links are visited", async () => {
  const search = site + "/search?lang=en";
  const endpoint = search + "&q=monthly+seats";
  const { post, calls } = fixture({
    [endpoint]: {
      results: [
        { url: "/pricing" },
        { url: "/pricing#details" },
        { url: "https://elsewhere.example/page" },
      ],
    },
    [page]: html,
  });
  const { body } = await post("find", {
    ...defaults,
    source: { search_url: search },
  });
  assert.equal(body.results[0].url, page);
  assert.deepEqual(calls, [endpoint, page]);
});
test("HTML search results are bounded and duplicate text is collapsed", async () => {
  const endpoint = site + "/search?q=monthly+seats";
  const pages = { [endpoint]: "" };
  for (let i = 0; i < 12; i++) {
    pages[endpoint] += '<a href="/item' + i + '">Link</a>';
    pages[site + "/item" + i] = html;
  }
  const { post, calls } = fixture(pages);
  const { body } = await post("find", {
    ...defaults,
    source: { search_url: site + "/search" },
  });
  assert.equal(calls.length, 7);
  assert.equal(body.results.length, 1);
});
test("same-site search follows relevant links, handles undated text and applies freshness", async () => {
  const { post } = fixture(
    {
      [site + "/"]:
        '<h1>Start</h1><p>Overview</p><a href="/pricing">Monthly seats</a>',
      [page]: html,
    },
    () => Date.parse("2026-12-14"),
  );
  const source = { page_url: site, follow_links: true };
  const all = await post("find", { ...defaults, source });
  assert.equal(all.body.results[0].url, page);
  assert.equal(all.body.results[1].date, null);
  const fresh = await post("find", {
    ...defaults,
    source,
    freshness: { max_age_days: 7 },
  });
  assert.equal(fresh.body.results.length, 1);
});
test("login walls return login_required warnings and empty JavaScript shells return unsupported errors", async () => {
  for (const content of [
    '<form><input type="password"></form>',
    "<div>Sign in to continue</div>",
  ]) {
    const { post } = fixture({ [page]: content });
    const { body } = await post("inspect", { url: page, query }, 200);
    assert.deepEqual(body.outline, []);
    assert.equal(body.warnings[0].code, "login_required");
  }
  const { post } = fixture({ [page]: '<div id="app"></div><script>render()</script>' });
  const { body } = await post("inspect", { url: page, query }, 422);
  assert.equal(body.error.code, "unsupported");
});
test("rejects private, local and malformed destinations before connecting", async () => {
  for (const ip of [
    "127.0.0.1",
    "192.168.0.1",
    "10.10.10.10",
    "::1",
    "::ffff:127.0.0.1",
    "169.254.169.254",
    "fe80::1",
    "fd00::1",
    "100.64.1.1",
  ])
    assert.equal(isPublic(ip), false);
  assert.equal(isPublic("1.1.1.1"), true);
  for (const value of [
    "file:///tmp",
    "https://user:secret@example.org",
    "http://example.org:9000",
    "ftp://example.org",
  ])
    assert.throws(() => publicUrl(value));
  await assert.rejects(
    retrieve("http://127.0.0.1", AbortSignal.timeout(500)),
    /public internet/,
  );
});
