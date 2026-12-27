import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import request from "supertest";
import { createApp } from "../app.js";
import { configFromApiKey, resolveAgentConfig, runAgentQuestion } from "../modules/agent/groqAgent.js";

test("resolveAgentConfig prioritizes Otari when present and BYOK auto-detects providers", () => {
  const dir = mkdtempSync(join(tmpdir(), "lens-env-"));
  try {
    writeFileSync(join(dir, ".env"), 'GROK API="gsk_testvalue123456"\nOTARI API="otk_v1_test123456"\n', "utf8");
    const cfg = resolveAgentConfig({}, [dir]);
    assert.equal(cfg.configured, true);
    assert.equal(cfg.provider, "otari");
    assert.equal(cfg.endpoint, "https://api.otari.ai/api/v1/chat/completions");
    assert.equal(cfg.apiKey, "otk_v1_test123456");

    assert.equal(configFromApiKey("otk_v1_abc")?.provider, "otari");
    assert.equal(configFromApiKey("gsk_abc")?.provider, "groq");
    assert.equal(configFromApiKey("AIzaTestKey123")?.provider, "gemini");
    assert.equal(configFromApiKey("sk-proj-123")?.provider, "openai");
    assert.equal(configFromApiKey("xai-test-123")?.provider, "xai");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("agent runs find -> inspect -> open tool loop and reports token savings", async () => {
  let turn = 0;
  const mockFetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    turn++;
    if (turn === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
          choices: [
            {
              message: {
                role: "assistant",
                tool_calls: [
                  {
                    id: "call_1",
                    type: "function",
                    function: {
                      name: "contextlens_find",
                      arguments: JSON.stringify({ query: "Atlas API rate limits" }),
                    },
                  },
                ],
              },
            },
          ],
        }),
      };
    }
    if (turn === 2) {
      const findOut = JSON.parse(body.messages.at(-1).content);
      assert.ok(findOut.results.length >= 1);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          usage: { prompt_tokens: 140, completion_tokens: 20, total_tokens: 160 },
          choices: [
            {
              message: {
                role: "assistant",
                tool_calls: [
                  {
                    id: "call_2",
                    type: "function",
                    function: {
                      name: "contextlens_inspect",
                      arguments: JSON.stringify({ url: findOut.results[0].url, query: "rate limits" }),
                    },
                  },
                ],
              },
            },
          ],
        }),
      };
    }
    if (turn === 3) {
      const inspectOut = JSON.parse(body.messages.at(-1).content);
      assert.ok(inspectOut.outline.length >= 1);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          usage: { prompt_tokens: 180, completion_tokens: 20, total_tokens: 200 },
          choices: [
            {
              message: {
                role: "assistant",
                tool_calls: [
                  {
                    id: "call_3",
                    type: "function",
                    function: {
                      name: "contextlens_open",
                      arguments: JSON.stringify({
                        url: inspectOut.url,
                        slice_id: inspectOut.outline[0].slice_id,
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        usage: { prompt_tokens: 220, completion_tokens: 30, total_tokens: 250 },
        choices: [
          {
            message: {
              role: "assistant",
              content: "Atlas limits depend on plan tier per the opened documentation.",
            },
          },
        ],
      }),
    };
  };

  const out = await runAgentQuestion({
    question: "What are the API rate limits for Atlas?",
    role: "Engineering",
    collection: "atlas",
    base: "http://127.0.0.1:8787",
    config: {
      configured: true,
      provider: "groq",
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      model: "openai/gpt-oss-120b",
      apiKey: "gsk_mock",
    },
    fetchImpl: mockFetch,
  });

  assert.equal(out.trace.map((t) => t.tool).join(","), "find,inspect,open");
  assert.ok(out.metrics.openedTokens > 0);
  assert.ok(out.metrics.fullDocumentTokens >= out.metrics.openedTokens);
  assert.equal(out.citations.length, 1);
  assert.match(out.answer, /Atlas limits/);
});

test("agent status endpoint never leaks secrets and rejects empty questions", async () => {
  const api = request(createApp(8787));
  const statusRes = await api.get("/agent/status").expect(200);
  assert.equal(typeof statusRes.body.configured, "boolean");
  assert.doesNotMatch(statusRes.text, /gsk_|xai-/);

  const badRes = await api.post("/agent").send({ question: "   " }).expect(400);
  assert.equal(badRes.body.error.code, "unsupported");
});
