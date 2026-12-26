import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import ipaddr from "ipaddr.js";

export class RetrievalError extends Error {
  constructor(message, code = "blocked", status = 422) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function publicUrl(value, base) {
  let url;
  try {
    url = new URL(value, base);
  } catch {
    throw new RetrievalError("Enter a complete public HTTP or HTTPS URL.");
  }
  url.hash = "";
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.port ||
    url.username ||
    url.password ||
    url.href.length > 3000
  )
    throw new RetrievalError(
      "Use a public HTTP(S) URL without credentials or custom ports.",
    );
  return url;
}

export function isPublic(address) {
  const ip = ipaddr.parse(address);
  if (ip.kind() === "ipv6" && !ip.match(ipaddr.parse("2000::"), 3))
    return false;
  return ip.range() === "unicast";
}

async function resolveHost(url, signal) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const pending = lookup(host, { all: true, order: "ipv4first" });
  pending.catch(() => {});
  let abort;
  try {
    const records = await Promise.race([
      pending,
      new Promise((_, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
      }),
    ]);
    if (!records.length || !records.every((r) => isPublic(r.address)))
      throw new RetrievalError("Only public internet addresses are supported.");
    return records[0];
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

const LIMIT = 20_000_000;
function userAgentFor(url) {
  const host = url.hostname.toLowerCase();
  if (host.endsWith("sec.gov")) return "ContextLens admin@contextlens.dev";
  if (/(wikipedia|wikisource|wikimedia)\.org$/.test(host)) {
    return "ContextLens/1.0 (https://github.com/shreshta-27/contextlens; admin@contextlens.dev)";
  }
  return "ContextLens/1.0 (public document reader)";
}
async function download(url, signal, { jar, post, resource }) {
  const record = await resolveHost(url, signal);
  const cookie = jar?.getCookieStringSync(url.href);
  // Use the validated address for this connection, preserving the hostname for TLS.
  const client = url.protocol === "https:" ? https : http;
  const response = await new Promise((resolve, reject) => {
    const req = client.request(
      url,
      {
        agent: false,
        signal,
        method: post ? "POST" : "GET",
        family: record.family,
        autoSelectFamily: false,
        lookup: (_host, _options, callback) =>
          callback(null, record.address, record.family),
        headers: {
          ...(cookie ? { cookie } : {}),
          ...(post
            ? {
                "content-type": "application/x-www-form-urlencoded",
                "content-length": Buffer.byteLength(post),
                origin: url.origin,
              }
            : {}),
          "user-agent": userAgentFor(url),
          accept:
            "text/html, application/json, text/plain, text/csv, application/xml, text/xml, application/xhtml+xml",
          "accept-encoding": "identity",
        },
      },
      resolve,
    );
    req.on("error", reject);
    req.end(post);
  });
  try {
    const { statusCode: status, headers } = response;
    for (const value of headers["set-cookie"] || [])
      jar?.setCookieSync(value, url.href, { ignoreError: true });
    if ([301, 302, 303, 307, 308].includes(status) && headers.location)
      return { location: headers.location, status };
    if (status === 404 || status === 410)
      throw new RetrievalError("The page was not found.", "not_found", 404);
    if(status===401)throw new RetrievalError("The source requires authentication.","login_required")
    if (status===403)
      throw new RetrievalError("Access denied. This page may require a login.");
    if (status === 429) {
      const error = new RetrievalError(
        "Source rate limit reached.",
        "blocked",
        429,
      );
      const after = headers["retry-after"];
      error.retryMs = Number.isFinite(Number(after))
        ? Number(after) * 1000
        : Date.parse(after) - Date.now();
      throw error;
    }
    if (status < 200 || status >= 300)
      throw new RetrievalError("The source returned HTTP " + status + ".");
    const type = headers["content-type"]?.split(";")[0].trim().toLowerCase();
    if (
      !(
        resource &&
        [
          "text/javascript",
          "application/javascript",
          "text/css",
          "application/x-javascript",
        ].includes(type)
      ) &&
      ![
        "text/html",
        "application/xhtml+xml",
        "text/plain",
        "application/json",
        "text/csv",
        "text/xml",
        "application/xml",
        "application/pdf",
      ].includes(type)
    )
      throw new RetrievalError(
        "This reader supports HTML, PDF, CSV, and plain text. Search endpoints can also return JSON.",
        "unsupported",
      );
    const chunks = [];
    let total = 0;
    const isPdf = type === "application/pdf";
    const partialCap = url.hostname === "aclanthology.org" && url.pathname.startsWith("/events/") ? 700_000 : 0;
    for await (const chunk of response) {
      total += chunk.length;
      if (partialCap && total >= partialCap) {
        chunks.push(chunk);
        break;
      }
      if (total > LIMIT)
        throw new RetrievalError(
          "Source exceeds the 20 MB retrieval limit.",
          "unsupported",
        );
      chunks.push(chunk);
    }
    let buffer = Buffer.concat(chunks);
    const enc = (headers["content-encoding"] || "").toLowerCase().trim();
    if (enc === "gzip") buffer = gunzipSync(buffer);
    else if (enc === "deflate") buffer = inflateSync(buffer);
    else if (enc === "br") buffer = brotliDecompressSync(buffer);
    return {
      type,
      body: isPdf ? "" : buffer.toString("utf8"),
      buffer: isPdf ? buffer : undefined,
      url: url.href,
    };
  } finally {
    response.destroy();
  }
}

export async function retrieve(value, deadline, origin, options = {}) {
  const isPdf = /\.pdf(?:$|\?)/i.test(value || "");
  const isSlowSource = isPdf || /aclanthology\.org/i.test(value || "");
  const signal = AbortSignal.any([deadline, AbortSignal.timeout(isPdf ? 15500 : isSlowSource ? 12500 : 7500)]);
  try {
    let url = publicUrl(value);
    let post = options.post;
    for (let hop = 0; hop <= 4; hop++) {
      signal.throwIfAborted();
      if (origin && url.origin !== origin)
        throw new RetrievalError(
          "A result redirected outside the selected site.",
        );
      const result = await download(url, signal, { ...options, post });
      if (!result.location) return result;
      if (post && [307, 308].includes(result.status))
        throw new RetrievalError("Cannot resend a sign-in form on redirect.");
      post = undefined;
      const next = publicUrl(result.location, url);
      if (url.protocol === "https:" && next.protocol === "http:")
        throw new RetrievalError("Insecure redirect blocked.");
      url = next;
    }
    throw new RetrievalError("Too many redirects.");
  } catch (error) {
    if (error instanceof RetrievalError) throw error;
    throw new RetrievalError(
      signal.aborted
        ? "The source timed out. Try a smaller page."
        : "Unable to reach this site. Check the URL and network connection.",
    );
  }
}
