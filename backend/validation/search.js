import { z } from "zod";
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
  .refine((a) => Boolean(a.cookie.trim() || (a.username.trim() && a.password)))
  .optional();
const access = {
  account,
  render: z.enum(["auto", "static", "browser"]).optional(),
};
export const schemas = {
  find: z.object({
    collection: z.literal("atlas").optional(),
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
