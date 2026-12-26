import { createApp } from "./app.js";
const port = Number(process.env.PORT || 8787);
createApp(port).listen(port, "127.0.0.1", () =>
  console.log("ContextLens listening at http://127.0.0.1:" + port),
);
