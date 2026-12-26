import express from "express";
import { z } from "zod";
import { documents, find, outline } from "./engine.js";
import { createLiveReader } from "./web/live.js";
import { RetrievalError } from "./web/transport.js";

const query = z.string().trim().min(1).max(2000);
const url = z.string().max(3000).url();
const contract = z.literal("agent-search/1");
const account = z
  .object({
    username: z.string().max(256),
    password: z.string().max(1024),
    login_url: url,
    cookie: z.string().max(4096),
  })
  .strict()
  .refine((a) => Boolean(a.cookie || (a.username && a.password)))
  .optional();
const access = {
  account,
  render: z.enum(["auto", "static", "browser"]).optional(),
};
const schemas = {
  find: z.object({
    ...access,
    contract,
    query,
    role: z.string().max(64).nullable(),
    source: z
      .union([
        z.object({ search_url: url }).strict(),
        z
          .object({ page_url: url, follow_links: z.boolean().optional() })
          .strict(),
      ])
      .optional(),
    freshness: z
      .object({ max_age_days: z.number().int().positive() })
      .nullable(),
  }),
  inspect: z.object({ contract, url, query, ...access }),
  open: z.object({
    contract,
    url,
    slice_id: z.string().min(1).max(200),
    ...access,
  }),
};
export function createApp(port = 8787, live = createLiveReader()) {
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
    app.post("/" + name, async (req, res) => {
      res.set("Cache-Control", "no-store");
      const parsed = schema.safeParse(req.body);
      if (!parsed.success)
        return fail(
          res,
          400,
          "unsupported",
          "Invalid agent-search/1 request for /" + name + ".",
        );
      const data = parsed.data;
      if (
        data.account &&
        (name === "find"
          ? !data.source
          : data.url.startsWith(base + "/sources/"))
      )
        return fail(
          res,
          400,
          "unsupported",
          "Choose a live HTTPS source for account access.",
        );
      if (name === "find")
        return res.json({
          results: data.source ? await live.find(data) : find(data, base),
        });
      const doc =
        documents.find((d) => base + "/sources/" + d.id === data.url) ??
        (name === "inspect"
          ? await live.inspect(data.url, data)
          : live.cached(data.url, data));
      if (!doc)
        return fail(
          res,
          404,
          "not_found",
          "Source unavailable or expired. Inspect the URL again.",
        );
      const { date, warnings } = doc;
      if (name === "inspect") {
        res.set("X-Retrieval-Mode", doc.rendered ? "browser" : "static");
        res.set("X-Document-Tokens", String(doc.fullTokens));
        const list = outline(doc, data.query).slice(0, 200);
        while (
          Buffer.byteLength(JSON.stringify({ outline: list, warnings })) > 65536
        )
          list.pop();
        return res.json({ outline: list, warnings });
      }
      const slice = doc.slices.find((s) => s.slice_id === data.slice_id);
      if (!slice)
        return fail(res, 404, "not_found", "No such slice for this document.");
      const { slice_id, kind, content } = slice;
      const result = { slice_id, kind, content, date, warnings };
      if (Buffer.byteLength(JSON.stringify(result)) > 262144)
        return fail(
          res,
          422,
          "unsupported",
          "The slice exceeds the response size limit.",
        );
      return res.json(result);
    });
  }
  app.use(express.static("dist"));
  app.use((err, req, res, next) =>
    err instanceof RetrievalError
      ? fail(res, err.status, err.code, err.message)
      : err.status && err.status < 500
        ? fail(res, err.status, "unsupported", "Invalid request body.")
        : fail(res, 500, "internal", "Unable to process request."),
  );
  return app;
}
