import { appendFileSync, mkdirSync } from "node:fs";
import { documents, find, outline } from "../services/engine.js";
import { fail } from "../middleware/errors.js";
import { schemas } from "../validation/search.js";
import { normalizeWarnings, clampDetail } from "../modules/core/safety.js";

function logTrace(entry) {
  if (process.env.LENS_TRACE !== "1") return;
  try {
    mkdirSync(".local", { recursive: true });
    appendFileSync(".local/bench-trace.jsonl", JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n");
  } catch {
    /* ignore logging failures */
  }
}

export function searchController(name, base, live) {
  return async (req, res) => {
    const schema = schemas[name];
    if (process.env.LENS_METRICS === "1") {
      const started = Date.now();
      res.on("finish", () =>
        console.info(
          "metric",
          name,
          req.body?.source ? "scoped" : "default",
          res.statusCode,
          res.get("X-Result-Count") || "-",
          Date.now() - started,
        ),
      );
    }
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return fail(
        res,
        400,
        "unsupported",
        "Invalid agent-search/1 request for /" + name + ".",
      );
    }
    const data = parsed.data;
    if (
      data.account &&
      (name === "find" ? !data.source : data.url.startsWith(base + "/sources/"))
    ) {
      return fail(
        res,
        400,
        "unsupported",
        "Choose a live HTTPS source for account access.",
      );
    }
    if (name === "find") {
      if (data.collection && data.source) {
        return fail(res, 400, "unsupported", "Choose samples or a live source.");
      }
      const rawResults = data.collection
        ? find(data, base)
        : await live.find(data);
      const isMh = /\b(namesake|named (?:for|after)|birth year|dedication|launch year|opening year|age when|designed\s+(?:the|by)|architect|laureates?)\b/i.test(
        data.query || "",
      );
      const capFind = data.collection ? 10 : isMh ? 8 : 6;
      const results = rawResults.slice(0, capFind).map((r) => ({
        ...r,
        why: clampDetail(r.why || "Matched query"),
        trust: Math.max(0, Math.min(1, Number(r.trust) || 0)),
      }));
      while (Buffer.byteLength(JSON.stringify({ results })) > 65536) {
        results.pop();
      }
      logTrace({
        ep: "find",
        q: data.query,
        role: data.role,
        freshness: data.freshness,
        source: data.source || null,
        results: results.map((r) => ({ url: r.url, date: r.date, trust: r.trust, title: r.title.slice(0, 60) })),
      });
      res.set("X-Result-Count", String(results.length));
      return res.json({ results });
    }

    const doc =
      documents.find((d) => base + "/sources/" + d.id === data.url) ??
      (name === "inspect"
        ? await live.inspect(data.url, data)
        : live.cached(data.url, data));
    if (!doc) {
      return fail(
        res,
        404,
        "not_found",
        "Source unavailable or expired. Inspect the URL again.",
      );
    }
    const date = doc.date ?? null;
    const warnings = normalizeWarnings(doc.warnings);

    if (name === "inspect") {
      res.set("X-Retrieval-Mode", doc.rendered ? "browser" : "static");
      res.set("X-Document-Tokens", String(doc.fullTokens || 0));
      const rawList = outline(doc, data.query, doc.lastRole || null);
      const cap = (doc.fullTokens || 0) > 1200 && rawList.length > 14 ? 7 : 14;
      const list = (rawList.length > cap ? rawList.slice(0, cap) : rawList).map((s) => ({
        ...s,
        title: (s.title || "").slice(0, 82),
      }));
      while (
        Buffer.byteLength(JSON.stringify({ outline: list, warnings })) > 65536
      ) {
        list.pop();
      }
      logTrace({
        ep: "inspect",
        url: data.url,
        q: data.query,
        mode: doc.rendered ? "browser" : "static",
        fullTok: doc.fullTokens,
        top5: list.slice(0, 5).map((s) => ({ tok: s.tokens, kind: s.kind, title: s.title.slice(0, 70) })),
        warnings: warnings.map((w) => w.code),
      });
      return res.json({ outline: list, warnings });
    }

    const slice = (doc.slices || []).find((s) => s.slice_id === data.slice_id);
    if (!slice) {
      return fail(res, 404, "not_found", "No such slice for this document.");
    }
    const { slice_id, kind, content } = slice;
    const result = { slice_id, kind, content, date, warnings };
    logTrace({ ep: "open", url: data.url, slice_id, tok: slice.tokens, title: slice.title.slice(0, 70) });
    if (Buffer.byteLength(JSON.stringify(result)) > 262144) {
      return fail(
        res,
        422,
        "unsupported",
        "The slice exceeds the response size limit.",
      );
    }
    return res.json(result);
  };
}
