import { createApp } from "./app.js";
import { closeSharedBrowser } from "./modules/web/render.js";

const port = Number(process.env.PORT || 8787);
const server = createApp(port).listen(port, "127.0.0.1", () =>
  console.log("ContextLens listening at http://127.0.0.1:" + port),
);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    server.close();
    await closeSharedBrowser();
    process.exit(0);
  });
}
