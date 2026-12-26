import express from "express";
import { z } from "zod";
import { documents, find, outline } from "./engine.js";

const query = z.string().trim().min(1).max(2000);
const url = z.string().url();
const contract = z.literal("agent-search/1");
const schemas = {
  find: z.object({
    contract,
    query,
    role: z.string().max(64).nullable(),
    freshness: z
      .object({ max_age_days: z.number().int().positive() })
      .nullable(),
  }),
  inspect: z.object({ contract, url, query }),
  open: z.object({ contract, url, slice_id: z.string().min(1).max(200) }),
};
export function createApp(port = 8787) {
  const app = express();
  const base = "http://127.0.0.1:" + port;
  const fail = (res, status, code, message) =>
    res.status(status).json({ error: { code, message } });
  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));
  app.get("/health", (_, res) =>
    res.json({
      status: "ok",
      collection: "Atlas samples",
      size: documents.length,
    }),
  );
  app.get("/sources", (_, res) =>
    res.json(
      documents.map(({ id, title, date, site, type }) => ({
        id,
        title,
        date,
        site,
        type,
        url: base + "/sources/" + id,
      })),
    ),
  );
  app.get("/sources/:id", (req, res) => {
    const doc = documents.find((d) => d.id === req.params.id);
    if (!doc) return fail(res, 404, "not_found", "Unknown document.");
    res
      .set(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'",
      )
      .send(
        '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{font:16px/1.6 system-ui;max-width:750px;margin:5vh auto;padding:24px;color:#203037}td,th{border:1px solid #ccc;padding:8px}table{border-collapse:collapse}</style><title>' +
          doc.title +
          "</title>ContextLens sample · " +
          doc.site +
          " · " +
          doc.date +
          "<h1>" +
          doc.title +
          "</h1>" +
          doc.html,
      );
  });
  for (const [name, schema] of Object.entries(schemas)) {
    app.post("/" + name, (req, res) => {
      if (req.body?.account || req.body?.source)
        return fail(
          res,
          400,
          "unsupported",
          "Remote sources and account access are unavailable in sample mode.",
        );
      const parsed = schema.safeParse(req.body);
      if (!parsed.success)
        return fail(
          res,
          400,
          "unsupported",
          "Invalid agent-search/1 request for /" + name + ".",
        );
      const data = parsed.data;
      if (name === "find") return res.json({ results: find(data, base) });
      const doc = documents.find((d) => base + "/sources/" + d.id === data.url);
      if (!doc)
        return fail(
          res,
          404,
          "not_found",
          "Source is outside the sample collection.",
        );
      const { date, warnings } = doc;
      if (name === "inspect") {
        res.set("X-Document-Tokens", String(doc.fullTokens));
        return res.json({ outline: outline(doc, data.query), warnings });
      }
      const slice = doc.slices.find((s) => s.slice_id === data.slice_id);
      if (!slice)
        return fail(res, 404, "not_found", "No such slice for this document.");
      const { slice_id, kind, content } = slice;
      return res.json({ slice_id, kind, content, date, warnings });
    });
  }
  app.use(express.static("dist"));
  app.use((err, req, res, next) =>
    err.status && err.status < 500
      ? fail(res, err.status, "unsupported", "Invalid request body.")
      : fail(res, 500, "internal", "Unable to process request."),
  );
  return app;
}
