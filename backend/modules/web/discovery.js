import { load } from "cheerio";
import { publicUrl, RetrievalError } from "./transport.js";
import { terms } from "../../services/engine.js";
import { candidateScore, roleTerms } from "./ranking.js";

const providers = [
  [
    "https://search.brave.com/search",
    "a.title[href],a.heading-serpresult[href],.snippet a[href^='https://'],.infobox-header-title a[href]",
  ],
  ["https://www.bing.com/search", "#b_results .b_algo h2 a[href]"],
  ["https://en.wikipedia.org/w/api.php", null],
];
const wikisourceProvider = ["https://en.wikisource.org/w/api.php", null];
const cooldown = new Map();
function destination(href) {
  let url = publicUrl(href);
  if (url.hostname === "www.bing.com" && url.pathname === "/ck/a") {
    const value = url.searchParams.get("u");
    if (!value?.startsWith("a1")) return;
    url = publicUrl(Buffer.from(value.slice(2), "base64url").toString("utf8"));
  }
  if (/(^|\.)(bing\.com|search\.brave\.com)$/.test(url.hostname)) return;
  if (/\.(pdf|zip|jpg|png|mp4|docx?)$/i.test(url.pathname)) return;
  return url.href;
}
async function search([base, selector], query, fetchPage, signal) {
  const url = new URL(base);
  if (Date.now() < (cooldown.get(base) || 0))
    throw new RetrievalError("Provider cooling down.");
  if (selector) url.searchParams.set("q", query);
  else {
    const phrase =
      query.match(/"([^"]{3,80})"/)?.[1] ??
      query.match(/\b[A-Z][\w-]+(?: [A-Z][\w-]+){1,4}\b/)?.[0];
    url.search = new URLSearchParams({
      action: "query",
      list: "search",
      format: "json",
      srlimit: "5",
      srsearch: phrase || query,
    });
  }
  let response;
  try {
    response = await fetchPage(url.href, signal, url.origin);
  } catch (error) {
    if (error.status === 429 || error.message.includes("HTTP 429"))
      cooldown.set(base, Date.now() + Math.max(60000, error.retryMs || 0));
    throw error;
  }
  if (!selector) {
    const host = url.hostname.includes("wikisource")
      ? "https://en.wikisource.org/wiki/"
      : "https://en.wikipedia.org/wiki/";
    const results = JSON.parse(response.body).query?.search || [];
    return results.map(({ title }, index) => ({
      href: host + encodeURIComponent(title.replaceAll(" ", "_")),
      label: title,
      index: index + 2,
    }));
  }
  const $ = load(response.body);
  const results = [];
  const nodes = $(selector);
  const anchors =
    nodes.length >= 3 || !base.includes("brave.com")
      ? nodes
      : $("a[href^='https://']").filter(
          (_, el) =>
            $(el).text().trim().length > 22 ||
            $(el).parent().hasClass("infobox-header-title"),
        );
  anchors.slice(0, 30).each((index, el) => {
    try {
      const label = $(el).text().trim();
      const href = destination($(el).attr("href"));
      if (href && !results.some((r) => r.href === href)) {
        // Ignore ungrounded adult/spam redirects from unauthenticated search engines.
        if (/(xvideos|xhamster|pornhub|xnxx|sexvid|inxxx)/i.test(href + " " + label)) return;
        results.push({ href, label, index });
      }
    } catch {
      /* skip unsupported links */
    }
  });
  return results;
}
export async function discover({ query, role, account }, fetchPage, deadline) {
  if (account)
    throw new RetrievalError("An account requires a specific source.");
  if (/^https?:\/\/\S+$/i.test(query)) return [publicUrl(query).href];
  const intent = roleTerms(role);
  const words = [...new Set(terms(query))];
  const expanded = [
    query,
    ...intent.filter((w) => !words.includes(w)).slice(0, 3),
  ].join(" ");
  const timeout = AbortSignal.any([deadline, AbortSignal.timeout(4800)]);
  const activeProviders =
    /\b(v\.|vs\.|u\.s\.|f\.\d+d|cir\.|court|opinion|majority|ruling|amendment)\b/i.test(
      query,
    )
      ? [...providers, wikisourceProvider]
      : providers;
  const responses = await Promise.allSettled(
    activeProviders.map((provider, i) =>
      search(provider, i === 0 ? expanded : query, fetchPage, timeout),
    ),
  );
  const candidates = new Map();
  for (const r of responses) {
    if (r.status !== "fulfilled") continue;
    for (const { href, label, index } of r.value) {
      const rel = candidateScore(label, href, words, intent);
      if (words.length && rel <= 0) continue;
      const weight = rel + 5 / (1 + index);
      const prev = candidates.get(href);
      candidates.set(
        href,
        prev === undefined ? weight : Math.max(prev, weight) + 2,
      );
    }
  }
  if (!candidates.size && responses.every((r) => r.status === "rejected"))
    throw new RetrievalError("Search services unavailable. Try a direct URL.");
  const hosts = new Map();
  return [...candidates]
    .sort((a, b) => b[1] - a[1])
    .map(([href]) => href)
    .filter((url) => {
      const host = new URL(url).hostname;
      hosts.set(host, (hosts.get(host) || 0) + 1);
      return hosts.get(host) <= 3;
    })
    .slice(0, 7);
}
