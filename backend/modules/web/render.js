import { chromium } from "playwright-core";
import { load } from "cheerio";
import { RetrievalError, publicUrl } from "./transport.js";

export function needsBrowser(page, mode) {
  if (
    mode === "static" ||
    !["text/html", "application/xhtml+xml"].includes(page.type)
  )
    return false;
  const $ = load(page.body);
  if ($('input[type="password"]').length) return false;
  if (mode === "browser") return true;
  if (!$("script").length) return false;
  $("script,style,template,noscript,nav,footer").remove();
  const text = $("body").text().replace(/\s+/g, " ").trim();
  return (
    text.length < 80 ||
    $("main:empty,#root:empty,#app:empty,[aria-busy=true],[data-loading]")
      .length > 0 ||
    /\b(loading (?:replies|posts|comments|content|results)|enable javascript|loading[.…])/i.test(
      text,
    )
  );
}

let running = 0;
const limit = 3;
let sharedBrowserPromise = null;
let idleTimer = null;

function scheduleIdleClose() {
  clearTimeout(idleTimer);
  if (running === 0 && sharedBrowserPromise) {
    idleTimer = setTimeout(() => {
      if (running === 0) void closeSharedBrowser();
    }, 3000).unref();
  }
}

async function getBrowser() {
  if (!sharedBrowserPromise) {
    sharedBrowserPromise = chromium
      .launch({
        channel: "chrome",
        chromiumSandbox: true,
        timeout: 6000,
        args: [
          "--disable-background-networking",
          "--disable-quic",
          "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
          "--host-resolver-rules=MAP * ~NOTFOUND",
        ],
        proxy: { server: "http://127.0.0.1:1", bypass: "<-loopback>" },
      })
      .then((b) => {
        b.on("disconnected", () => {
          sharedBrowserPromise = null;
        });
        return b;
      })
      .catch((err) => {
        sharedBrowserPromise = null;
        throw err;
      });
  }
  return sharedBrowserPromise;
}

export async function closeSharedBrowser() {
  clearTimeout(idleTimer);
  idleTimer = null;
  const pending = sharedBrowserPromise;
  sharedBrowserPromise = null;
  if (pending) {
    const b = await pending.catch(() => null);
    await b?.close().catch(() => {});
  }
}

export async function render(source, signal, read) {
  if (running >= limit)
    throw new RetrievalError("Browser busy. Retry shortly.");
  clearTimeout(idleTimer);
  running++;
  let browser;
  let context;
  const closeContext = () => context?.close().catch(() => {});
  const origin = new URL(source.url).origin;
  try {
    signal.throwIfAborted();
    browser = await getBrowser();
    signal.throwIfAborted();
    context = await browser.newContext({
      serviceWorkers: "block",
      acceptDownloads: false,
    });
    signal.addEventListener("abort", closeContext, { once: true });
    const page = await context.newPage();
    page.setDefaultTimeout(5500);
    let navigation = true,
      remaining = 32,
      bytes = 0,
      incomplete = false;
    const policy =
      "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-src 'none'";
    // No direct browser network access. Serve only validated, read-only resources.
    await context.route("**/*", async (route) => {
      const req = route.request();
      try {
        const url = publicUrl(req.url());
        if (url.origin !== origin || req.method() !== "GET")
          return await route.abort();
        if (req.isNavigationRequest()) {
          if (
            !navigation ||
            req.frame() !== page.mainFrame() ||
            url.href !== source.url
          )
            return await route.abort();
          navigation = false;
          return await route.fulfill({
            body: source.body,
            contentType: "text/html; charset=utf-8",
            headers: { "content-security-policy": policy },
          });
        }
        if (
          !["script", "fetch", "xhr", "stylesheet"].includes(req.resourceType())
        )
          return await route.abort();
        if (--remaining < 0 || bytes >= 3000000) throw Error();
        const asset = await read(url.href);
        bytes += Buffer.byteLength(asset.body);
        if (bytes > 3000000) throw Error();
        await route.fulfill({ body: asset.body, contentType: asset.type });
      } catch {
        incomplete = true;
        await route.abort().catch(() => {});
      }
    });
    await page.goto(source.url, { waitUntil: "domcontentloaded" });
    await page
      .waitForFunction(
        () => {
          const text = document.body?.innerText.trim() || "";
          return (
            text.length > 0 &&
            !/^(loading|please wait)[.… ]*$/i.test(text) &&
            !document.querySelector('[aria-busy="true"]')
          );
        },
        null,
        { timeout: 2800 },
      )
      .catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 1600 }).catch(() => {
      incomplete = true;
    });
    const body = await page.evaluate(() => {
      for (const details of document.querySelectorAll("details"))
        details.open = true;
      const toHide = [];
      for (const el of document.querySelectorAll(
        "body *:not(script):not(style)",
      )) {
        const css = getComputedStyle(el);
        if (
          css.display === "none" ||
          css.visibility === "hidden" ||
          css.opacity === "0"
        )
          toHide.push(el);
      }
      for (const el of toHide) el.hidden = true;
      return document.documentElement.outerHTML;
    });
    if (Buffer.byteLength(body) > 2500000)
      throw new RetrievalError(
        "Rendered page exceeds the size limit.",
        "unsupported",
      );
    return { ...source, body, rendered: true, incomplete };
  } catch (e) {
    if (e instanceof RetrievalError) throw e;
    if (!browser && !signal.aborted)
      throw new RetrievalError(
        "Could not launch Google Chrome. Install Chrome or select Static HTML.",
        "unsupported",
      );
    throw new RetrievalError(
      "Browser rendering failed or timed out. Try Static HTML.",
      "unsupported",
    );
  } finally {
    signal.removeEventListener("abort", closeContext);
    await closeContext();
    running--;
    scheduleIdleClose();
  }
}
