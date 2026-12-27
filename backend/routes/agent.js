import { Router } from "express";
import { z } from "zod";
import { fail } from "../middleware/errors.js";
import { resolveAgentConfig, runAgentQuestion } from "../modules/agent/groqAgent.js";

const agentRequestSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  role: z.string().trim().max(80).nullable().optional(),
  freshness: z.object({ max_age_days: z.number().int().positive() }).nullable().optional(),
  collection: z.literal("atlas").nullable().optional(),
  source: z
    .object({
      page_url: z.string().url().max(3000).optional(),
      search_url: z.string().url().max(3000).optional(),
      follow_links: z.boolean().optional(),
    })
    .nullable()
    .optional(),
  model: z.string().trim().max(120).optional(),
  provider: z.enum(["otari", "groq", "gemini", "openai", "openrouter", "xai"]).nullable().optional(),
  apiKey: z.string().trim().max(300).nullable().optional(),
});

export function agentRoutes(base, live) {
  const router = Router();

  router.get("/agent/status", (_, res) => {
    const config = resolveAgentConfig();
    res.set("Cache-Control", "no-store");
    return res.json({
      configured: config.configured,
      provider: config.provider,
      model: config.model,
      models: config.availableModels || [],
    });
  });

  router.post("/agent", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const parsed = agentRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return fail(res, 400, "unsupported", "Provide a valid question (1-2000 characters).");
    }
    try {
      const result = await runAgentQuestion({
        ...parsed.data,
        base,
        live,
      });
      return res.json(result);
    } catch (error) {
      return fail(
        res,
        error.status || 500,
        error.code || "internal",
        error.message || "Unable to run agent request.",
      );
    }
  });

  router.post("/agent/stream", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const parsed = agentRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return fail(res, 400, "unsupported", "Provide a valid question (1-2000 characters).");
    }
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const writeEvent = (event, data) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await runAgentQuestion({
        ...parsed.data,
        base,
        live,
        onEvent: writeEvent,
      });
    } catch (error) {
      writeEvent("error", {
        code: error.code || "internal",
        message: error.message || "Unable to run agent request.",
      });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  return router;
}
