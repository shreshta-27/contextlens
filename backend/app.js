import express from "express";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { searchRoutes } from "./routes/search.js";
import { sourceRoutes } from "./routes/sources.js";
import { agentRoutes } from "./routes/agent.js";
import { createLiveReader } from "./modules/web/live.js";
import { errors } from "./middleware/errors.js";

export function createApp(port = 8787, live = createLiveReader()) {
  const app = express();
  const base = "http://127.0.0.1:" + port;
  const dist = fileURLToPath(new URL("../frontend/dist/", import.meta.url));
  app.disable("x-powered-by");
  app.use((_, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    next();
  });
  app.use(express.json({ limit: "32kb" }));
  app.use(sourceRoutes(base), searchRoutes(base, live), agentRoutes(base, live));
  app.use(express.static(dist));
  app.get("/workspace/{*path}", (_, res) => res.sendFile(join(dist, "index.html")));
  app.use(errors);
  return app;
}
