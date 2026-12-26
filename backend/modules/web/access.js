import { CookieJar } from "tough-cookie";
import { load } from "cheerio";
import { createHmac, randomBytes } from "node:crypto";
import { publicUrl, RetrievalError } from "./transport.js";
import { needsBrowser, render } from "./render.js";

const key = randomBytes(32);
export function scope({ account, render = "auto" } = {}) {
  return (
    render +
    ":" +
    (account
      ? createHmac("sha256", key)
          .update(
            JSON.stringify([
              account.login_url || "",
              account.username || "",
              account.password || "",
              (account.cookie || "").trim(),
            ]),
          )
          .digest("hex")
      : "public")
  );
}
export function checkAccess(value, account) {
  const target = publicUrl(value);
  if (!account) return;
  const login = publicUrl(account.login_url);
  if (login.protocol !== "https:" || target.origin !== login.origin)
    throw new RetrievalError(
      "Account access requires an HTTPS page and sign-in URL on the same origin.",
    );
}

// One explicit form submission. Never pass login credentials to page JavaScript.
async function signIn(account, jar, request) {
  if (account.cookie?.trim()) {
    for (const pair of account.cookie.trim().split(";")) {
      if (!/^[^\s=;]+=[^;\r\n]*$/.test(pair.trim()))
        throw new RetrievalError(
          "Expected a session cookie in name=value format.",
        );
      const saved = jar.setCookieSync(
        pair.trim() + "; Path=/; Secure; HttpOnly",
        account.login_url,
        { ignoreError: true },
      );
      if (!saved) throw new RetrievalError("Invalid session cookie.");
    }
    return;
  }
  const login = await request(account.login_url);
  const beforeCookies = jar.getCookieStringSync(account.login_url);
  const $ = load(login.body);
  const password = $('form input[type="password"][name]').first();
  const form = password.closest("form");
  const username = form
    .find(
      'input[name][type="email"],input[name][type="text"],input[name]:not([type])',
    )
    .first();
  if (!username.length || form.attr("method")?.toLowerCase() !== "post")
    throw new RetrievalError(
      "A standard POST sign-in form is required. Interactive sign-in is unavailable.",
    );
  const action = publicUrl(form.attr("action") || login.url, login.url);
  checkAccess(action.href, account);
  const fields = new URLSearchParams();
  form
    .find('input[type="hidden"][name]')
    .each((_, el) => fields.append(el.attribs.name, el.attribs.value || ""));
  fields.set(username.attr("name"), account.username);
  fields.set(password.attr("name"), account.password);
  const result = await request(action.href, { post: fields.toString() });
  const afterCookies = jar.getCookieStringSync(account.login_url);
  if (
    !jar.serializeSync().cookies.length ||
    (afterCookies === beforeCookies && !result.body) ||
    load(result.body)('form input[type="password"]').length
  )
    throw new RetrievalError(
      "Sign-in was not confirmed. Check access or provide an authorized session.",
    );
}

export async function readerFor(target, options, fetchPage, deadline) {
  const { account, render: mode = "auto" } = options;
  checkAccess(target, account);
  const jar = new CookieJar();
  const bound = account && publicUrl(target).origin;
  const request = async (url, params = {}, origin) => {
    checkAccess(url, account);
    return fetchPage(url, deadline, bound || origin, { ...params, jar });
  };
  if (account) await signIn(account, jar, request);
  return async (url, origin) => {
    const page = await request(url, {}, origin);
    if (!needsBrowser(page, mode)) return page;
    return render(page, deadline, (asset) =>
      request(asset, { resource: true }, new URL(page.url).origin),
    );
  };
}
