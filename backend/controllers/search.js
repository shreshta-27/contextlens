import { documents, find, outline } from "../services/engine.js";
import { fail } from "../middleware/errors.js";
import { schemas } from "../validation/search.js";
import { normalizeWarnings, clampDetail } from "../modules/core/safety.js";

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
      const results = rawResults.slice(0, 10).map((r) => ({
        ...r,
        why: clampDetail(r.why || "Matched query"),
        trust: Math.max(0, Math.min(1, Number(r.trust) || 0)),
      }));
      while (Buffer.byteLength(JSON.stringify({ results })) > 65536) {
        results.pop();
      }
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
      const list = outline(doc, data.query, doc.lastRole || null).slice(0, 200);
      while (
        Buffer.byteLength(JSON.stringify({ outline: list, warnings })) > 65536
      ) {
        list.pop();
      }
      return res.json({ outline: list, warnings });
    }

    const slice = (doc.slices || []).find((s) => s.slice_id === data.slice_id);
    if (!slice) {
      return fail(res, 404, "not_found", "No such slice for this document.");
    }
    const { slice_id, kind, content } = slice;
    const result = { slice_id, kind, content, date, warnings };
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
