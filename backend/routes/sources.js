import {Router} from "express";import {documents} from "../services/engine.js";import {fail} from "../middleware/errors.js";export function sourceRoutes(base){const router=Router();  router.get("/health", (_, res) =>
    res.json({
      status: "ok",
      collection: "Atlas samples",
      size: documents.length,
    }),
  );
  router.get("/sources", (_, res) =>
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
  router.get("/sources/:id", (req, res) => {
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
return router}
