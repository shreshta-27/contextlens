import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const width of [1366, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 880 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(12000);
    await page.goto("http://127.0.0.1:5173");
    await page.locator("table").waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: ".local/" + width + ".png", fullPage: true });
    assert.equal(await page.locator("td").nth(1).innerText(), "100");
    assert.ok(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    );
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("Outline").click();
    await page.getByText("Handling HTTP 429", { exact: false }).first().click();
    await page.locator("blockquote").waitFor();
    assert.match(await page.locator("blockquote").innerText(), /Retry-After/);
    await button("JSON").click();
    await page.locator("pre").waitFor();
    await page.getByLabel("Search query").fill("Atlas");
    await page.getByLabel("Role", { exact: true }).selectOption("Security");
    await button("Search").click();
    await page.locator(".active.security, .active .security").waitFor();
    await page.getByLabel("Search query").fill("noresultxyz");
    await button("Search").click();
    await button("Reset search").click();
    await page.locator("table").waitFor();
    if (width < 950) await button("Toggle navigation").click();
    await button("API explorer").click();
    await button("/open").click();
    assert.match(await page.locator("main pre").innerText(), /slice_id/);
    await button("Close").click();
    await button("Web search").click();
    assert.equal(await page.getByLabel("Public URL").count(), 0);
    assert.equal(await page.getByLabel("Access", { exact: true }).count(), 0);
    if (process.env.TEST_DISCOVERY === "1") {
      await page.getByLabel("Search query").fill("Mount Fuji elevation metres");
      await button("Search").click();
      await page
        .locator("article h2")
        .filter({ hasText: /Mount Fuji/i })
        .first()
        .waitFor({ timeout: 22000 });
      await page.screenshot({
        path: ".local/search-" + width + ".png",
        fullPage: true,
      });
    }
    await page.getByLabel("Source mode").selectOption("");
    await button("Live web").click();
    await page.getByLabel("Public URL").fill("http://127.0.0.1/");
    await page.getByLabel("Search query").fill("Test");
    await button("Search").click();
    await page.getByText(/Only public internet addresses/).waitFor();
    await page.getByLabel("Public URL").fill("https://sample.invalid/thread");
    await page.getByLabel("Access", { exact: true }).selectOption("form");
    await page.getByLabel("Sign-in URL").fill("https://wrong.invalid/login");
    await page.getByLabel("Username").fill("fixture-user");
    await page.getByLabel("Password", { exact: true }).fill("fixture-only");
    await page.screenshot({
      path: ".local/access-" + width + ".png",
      fullPage: true,
    });
    await button("Search").click();
    await page.getByText(/same origin/).waitFor();
    await button("Clear access").click();
    assert.equal(await page.getByLabel("Username").count(), 0);
    assert.doesNotMatch(
      await page.evaluate(() => JSON.stringify(localStorage)),
      /fixture-only|fixture-user/,
    );
    await page.getByLabel("Rendering").selectOption("browser");
    if (process.env.TEST_LIVE === "1") {
      await button("Try benchmark guide").click();
      await button("Search").click();
      await page.locator("article blockquote").waitFor();
      await page.getByText("JavaScript rendered").waitFor();
      assert.match(
        await page.locator("article h2").innerText(),
        /Flame benchmark guide/,
      );
      await page.screenshot({
        path: ".local/live-" + width + ".png",
        fullPage: true,
      });
      await button("Outline").click();
      await page
        .locator(".slice")
        .filter({ hasText: "Submission checklist" })
        .first()
        .click();
      assert.match(
        await page.locator("blockquote").innerText(),
        /repo|video|final/i,
      );
      await button("Outline").click();
      await page.locator(".slice").filter({ hasText: "A2-05" }).first().click();
      assert.match(await page.locator("blockquote").innerText(), /Rafiyev/);
      assert.doesNotMatch(
        await page.locator(".savings").innerText(),
        /100% fewer/,
      );
      assert.ok(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
    }
    assert.deepEqual(errors, []);
    console.log("Passed browser checks at " + width + "px");
  }
} finally {
  await browser.close();
}

