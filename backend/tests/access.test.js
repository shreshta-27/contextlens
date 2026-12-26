import { after, test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../app.js";
import { createLiveReader } from "../modules/web/live.js";
import { closeSharedBrowser, needsBrowser } from "../modules/web/render.js";

after(() => closeSharedBrowser());

const origin = "https://community.example";
const url = origin + "/forum";
const login_url = origin + "/login";
const account = {
  username: "",
  password: "",
  cookie: "session=alex",
  login_url,
};
const query = "accepted reply";
const privatePage = (user) =>
  "<h1>Private forum</h1><p>Reply for " + user + "</p>";
const wall =
  '<form method="POST" action="/auth"><input type="hidden" name="nonce" value="fixture"><input name="email" type="email"><input name="password" type="password"></form>';
const shell =
  '<h1>Forum</h1><div id="root">Loading replies…</div><script src="/app.js"></script>';
function fixture({ dynamic = false } = {}) {
  const calls = [];
  let now = 0;
  const reader = createLiveReader(
    async (target, signal, bound, { jar, post }) => {
      assert.equal(bound, origin);
      calls.push(target);
      const html = (body) => ({ url: target, type: "text/html", body });
      if (target === login_url) return html(wall);
      if (target === origin + "/auth") {
        const data = new URLSearchParams(post);
        assert.equal(data.get("nonce"), "fixture");
        if (data.get("password") !== "test-only") return html(wall);
        jar.setCookieSync(
          "session=" + data.get("email") + "; HttpOnly; Secure; Path=/",
          target,
        );
        return html("<p>Signed in</p>");
      }
      const user = jar.getCookieStringSync(target).split("=")[1];
      if (!user) return html(wall);
      if (target === url) return html(dynamic ? shell : privatePage(user));
      if (target === origin + "/app.js")
        return {
          url: target,
          type: "application/javascript",
          body: `
      fetch('https://other.example/third-party').catch(()=>{})
      fetch('/replies').then(r=>r.json()).then(rows=>{
        document.getElementById('root').innerHTML=rows.map((row,i)=>'<h2>Reply '+(i+1)+'</h2><p>'+row+'</p>').join('')+'<p style="visibility:hidden">Hidden text</p>'
      })
    `,
        };
      if (target === origin + "/replies")
        return {
          url: target,
          type: "application/json",
          body: JSON.stringify(
            Array.from({ length: 14 }, (_, i) =>
              i === 13 ? "Accepted reply for " + user : "Still investigating",
            ),
          ),
        };
      throw Error("Unexpected resource");
    },
    () => now,
  );
  const api = request(createApp(8787, reader));
  const send = (path, params, status = 200) =>
    api
      .post("/" + path)
      .send({ contract: "agent-search/1", ...params })
      .expect(status);
  return { send, calls, expire: () => (now += 120001) };
}
test("private snapshot expires and cannot be read anonymously or by a different account", async () => {
  const { send, expire } = fixture();
  const inspect = await send("inspect", { url, query, account });
  const slice_id = inspect.body.outline[0].slice_id;
  assert.equal(inspect.headers["cache-control"], "no-store");
  await send("open", { url, slice_id }, 404);
  const other = { ...account, cookie: "session=bea" };
  await send("inspect", { url, query, account: other });
  await send("open", { url, slice_id, account: other }, 404);
  const result = await send("open", { url, slice_id, account });
  assert.equal(result.body.content, "Reply for alex");
  expire();
  await send("open", { url, slice_id, account }, 404);
});
test("account scope rejects incompatible destinations before any request", async () => {
  const { send, calls } = fixture();
  for (const target of [
    "http://community.example/forum",
    "https://others.example/forum",
  ]) {
    await send("inspect", { url: target, query, account }, 422);
  }
  await send(
    "inspect",
    { url, query, account: { ...account, cookie: "bad" } },
    422,
  );
  assert.equal(calls.length, 0);
});
test("standard form login submits once and reuses the snapshot", async () => {
  const { send, calls } = fixture();
  const credentials = {
    ...account,
    username: "bea",
    password: "test-only",
    cookie: "",
  };
  const found = await send("find", {
    query,
    role: null,
    freshness: null,
    source: { page_url: url },
    account: credentials,
  });
  assert.equal(found.body.results[0].url, url);
  const inspected = await send("inspect", { url, query, account: credentials });
  const opened = await send("open", {
    url,
    slice_id: inspected.body.outline[0].slice_id,
    account: credentials,
  });
  assert.equal(opened.body.content, "Reply for bea");
  assert.doesNotMatch(found.text + inspected.text + opened.text, /test-only/);
  assert.deepEqual(calls, [login_url, origin + "/auth", url]);
  const failure = await send(
    "inspect",
    { url, query, account: { ...credentials, password: "wrong" } },
    422,
  );
  assert.equal(failure.body.error.code, "blocked");
  assert.equal(calls.length, 5);
});
test("automatic rendering leaves ordinary documents and sign-in forms alone", () => {
  const auto = (body) => needsBrowser({ body, type: "text/html" }, "auto");
  assert.equal(auto(wall), false);
  assert.equal(auto(privatePage("alex")), false);
  assert.equal(auto(shell), true);
});
test("isolated Chrome loads fourteen JS replies from an authenticated fixture", async () => {
  const { send, calls } = fixture({ dynamic: true });
  const inspected = await send("inspect", { url, query, account });
  assert.equal(inspected.headers["x-retrieval-mode"], "browser");
  assert.equal(inspected.body.outline.length, 14);
  const best = inspected.body.outline[0];
  assert.equal(best.title, "Reply 14");
  const opened = await send("open", { url, slice_id: best.slice_id, account });
  assert.equal(opened.body.content, "Accepted reply for alex");
  assert.deepEqual(calls, [url, origin + "/app.js", origin + "/replies"]);
});
test("sign-in forms cannot forward credentials off site", async () => {
  const calls = [];
  const reader = createLiveReader(async (target) => {
    calls.push(target);
    return {
      url: target,
      type: "text/html",
      body: wall.replace("/auth", "https://other.example/auth"),
    };
  });
  const api = request(createApp(8787, reader));
  const blocked = await api
    .post("/inspect")
    .send({
      contract: "agent-search/1",
      url,
      query,
      account: {
        ...account,
        cookie: "",
        username: "alex",
        password: "test-only",
      },
    })
    .expect(422);
  assert.equal(blocked.body.error.code, "blocked");
  assert.deepEqual(calls, [login_url]);
  assert.doesNotMatch(blocked.text, /test-only/);
});
test("forced static mode does not claim a loading placeholder is evidence", async () => {
  const reader = createLiveReader(async (target) => ({
    url: target,
    type: "text/html",
    body: "<p>Loading replies…</p><script>render()</script>",
  }));
  const api = request(createApp(8787, reader));
  const blocked = await api
    .post("/inspect")
    .send({ contract: "agent-search/1", url, query, render: "static" })
    .expect(422);
  assert.equal(blocked.body.error.code, "unsupported");
});
