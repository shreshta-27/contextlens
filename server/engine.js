import { load } from "cheerio";
import { getEncoding } from "js-tiktoken";
import { createHash } from "node:crypto";
import { collection } from "./collection.js";

const encoder = getEncoding("cl100k_base");
const count = (text) => encoder.encode(text, [], []).length;
const clean = (text) => text.replace(/\s+/g, " ").trim();
const stop = new Set(
  "a an and are at by can do does for from how i in is it many my of on per the to what when which with".split(
    " ",
  ),
);
function terms(text) {
  return (
    text
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.filter((w) => !stop.has(w))
      .map((w) => w.replace(/(?<=\w{3})s$/, "")) ?? []
  );
}
function matches(query, text) {
  const bag = new Set(terms(text));
  return query.filter((word) => bag.has(word)).length;
}

function extract(doc) {
  const $ = load(doc.html);
  const warnings = [];
  const hidden = $('script,style,[hidden],[aria-hidden="true"]');
  if (hidden.length)
    warnings.push({
      code: "injection",
      detail: "Hidden content was excluded from this sample.",
    });
  hidden.remove();
  if (doc.type === "archive")
    warnings.push({
      code: "outdated",
      detail: "Retired version. Quotas are historical.",
    });
  const slices = [];
  let heading = doc.title;
  let body = [];
  function add(kind, title, content) {
    const slice_id = createHash("sha256")
      .update(JSON.stringify([doc.id, doc.date, slices.length, title, content]))
      .digest("hex")
      .slice(0, 20);
    slices.push({ kind, title, content, tokens: count(content), slice_id });
  }
  function flush() {
    if (body.length) add("section", heading, body.join("\n"));
    body = [];
  }
  $("h2,p,table").each((_, element) => {
    const node = $(element);
    if (element.name === "h2") {
      flush();
      heading = clean(node.text());
    }
    if (element.name === "p") body.push(clean(node.text()));
    if (element.name === "table") {
      flush();
      const rows = node
        .find("tr")
        .toArray()
        .map((row) =>
          $(row)
            .children("td,th")
            .toArray()
            .map((cell) => clean($(cell).text()))
            .join(" | "),
        );
      add(
        "table",
        clean(node.find("caption").text()) || heading,
        rows.join("\n"),
      );
    }
  });
  flush();
  const text = slices.map((s) => s.title + "\n" + s.content).join("\n");
  return { ...doc, warnings, slices, text, fullTokens: count(text) };
}

export const documents = collection.map(extract);
export function find({ query, role, freshness }, base, now = Date.now()) {
  const words = [...new Set(terms(query))];
  const candidates = [];
  for (const d of documents) {
    const age = now - Date.parse(d.date);
    if (freshness && age > freshness.max_age_days * 86400000) continue;
    const hits = matches(words, d.site + " " + d.title + " " + d.text);
    if (!hits) continue;
    const fit = d.roles.includes(role?.toLowerCase());
    const trust = { reference: 0.95, article: 0.72, archive: 0.45 }[d.type];
    const score =
      hits * 3 +
      matches(words, d.site + " " + d.title) * 2 +
      Number(fit) * 5 +
      trust * 3;
    const reason = {
      reference: "First-party reference",
      article: "Developer article",
      archive: "Retired version",
    }[d.type];
    const why =
      reason +
      (fit ? " · " + role + " match" : "") +
      " · " +
      hits +
      "/" +
      words.length +
      " terms";
    candidates.push({
      score,
      result: {
        title: d.title,
        date: d.date,
        url: base + "/sources/" + d.id,
        trust,
        why,
      },
    });
  }
  return candidates
    .sort(
      (a, b) => b.score - a.score || b.result.date.localeCompare(a.result.date),
    )
    .slice(0, 10)
    .map((item) => item.result);
}

export function outline(doc, query) {
  const words = terms(query);
  const rank = (s) =>
    matches(words, s.title) * 3 +
    matches(words, s.content) +
    (s.kind === "table" ? 0.5 : 0);
  return [...doc.slices]
    .sort((a, b) => rank(b) - rank(a))
    .map(({ content, ...item }) => item);
}
