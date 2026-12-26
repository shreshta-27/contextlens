# ContextLens · Search playground, live retrieval and access

The playground starts with five fictional Atlas documents. The agent API defaults to web discovery. Neither mode needs MongoDB or API keys.

## Module 4 checks

1. Choose **Web search**. Enter a public query such as "Mount Fuji elevation metres" without a URL. Inspect the top matches and compare the evidence with the original source. Public queries can go to Brave Search, Bing and Wikipedia. Search coverage depends on availability, rate limits and page layout.
2. Open **API explorer** and check that the web request omits source, account and collection. Atlas samples now require the explicit field `"collection":"atlas"`. Supplied sites and account searches stay separate from general discovery.
3. Change role and check the result explanations. Scores combine BM25, title and role matches, freshness and evidence signals. The trust value is a heuristic. No relevance ranking guarantees the answer.
4. Run `npm test` for offline provider fixtures and regression tests. With the development server running, use `$env:TEST_DISCOVERY="1"; npm run test:browser` in PowerShell to test live web discovery.

## Module 3 checks

Install Google Chrome for browser rendering and the full test suite. Run `npm ci` after pulling dependency changes. Keep the local server on loopback.

1. Open Live web, select Try benchmark guide and run Search. Compare Static HTML and JavaScript. Check the retrieval label above the evidence tabs and open an outline item. Auto render switches to Chrome for thin JavaScript shells and loading markers.
2. Run `node --test tests/access.test.js` to test an isolated fictional forum. The tests supply a fake session, load 14 replies via JavaScript, and check that the accepted reply is retrieved. No external login is needed.
3. For a negative test, enter https://sample.invalid/thread, choose Sign-in form, enter https://wrong.invalid/login and dummy values, then Search. Expect a same-origin error. Clear access should remove the private fields and results.
4. If you have an authorized disposable test account, supply the HTTPS page URL and the sign-in URL on the same origin. Use either a standard HTML POST form or a test session cookie in name=value format. Never use personal credentials or share private evidence. Check that the API explorer shows [redacted] for the account. Change the target or clear access before another test.

The browser uses an isolated Chrome instance with same-origin GET requests for scripts, styles and data. External scripts, writes, SSO, CAPTCHA, MFA and interactive login workflows are unsupported. Some sites may return incomplete content. The account form posts once and does not retry rejected credentials. The optional API field `account` has four string fields `username`, `password`, `login_url` and `cookie`. Send empty strings for unused fields. Keep the same account and rendering mode across find, inspect and open. Private snapshots expire after two minutes. Clearing the tab removes form state and results, without signing out remotely or immediately evicting server snapshots.

## Live web checks

1. Click **Live web**, **Try benchmark guide**, then **Search**. Expect a result from hack.produck.dev. Select **Outline** and open a practice prompt. Check the citation against the original page.
2. Switch **Single page** to **Page + links**. Search again to rank the starting page and up to six same-origin links. Inaccessible links may be skipped.
3. Use **Search endpoint** with a public GET search URL. The API sets the q parameter and accepts HTML anchors, JSON result arrays, or objects with results, items, hits or links arrays. Public directories with only external matches use new cookie jars for each external page. Account searches and Page + links always stay on the selected origin. Confirm source.search_url in the API explorer.
4. Try http://127.0.0.1/ in Single page mode. Expect an explicit rejection. Try a login-only page or an unsupported file and check the error state.
5. Return to **Atlas collection** and run the original smoke cases below. History only stores sample searches. Do not supply secrets or signed URLs. Queries in endpoint mode go to the selected website.

The live reader handles HTML and UTF-8 text on standard HTTP(S) ports. PDFs and general web indexing are outside this module. Date filters exclude unknown dates. The server keeps up to 40 snapshots in memory with five minutes of reuse for public documents. Search again to refresh stale evidence. Each download is capped at 1 MB. The live score uses basic metadata and does not verify facts.

## Start here

Use Node 22.12 or newer and npm. In a checkout containing this module, run the following from the repository root.

```sh
npm ci
npm test
npm run dev
```

Open [the playground](http://127.0.0.1:5173). Wait for **API connected**. Leave the terminal open and stop both services with Ctrl+C. The Express API uses port 8787. Use the default ports for development.

For the production build, stop the dev server, run `npm run build` and then `npm start`. Visit [the combined app](http://127.0.0.1:8787).

## Manual checks

| Action | Expected result |
| --- | --- |
| Load the default search | Atlas Docs ranks first. Free allows 100 requests/min and 10,000/day. Pro allows 1,000/min. |
| Click Outline, then Handling HTTP 429 | The selected paragraph mentions Retry-After. JSON contains only the selected slice and its metadata. |
| Copy citation and paste into a scratch file | Title, section, date, local source URL and evidence are present. Local links work while the API runs on your machine. |
| Search Atlas with Engineering, Finance, then Security | The top sources are Atlas Docs, Atlas Billing and Atlas Trust in that order. Click Search after changing the role. |
| Select Dev Journal | A hidden-content warning appears. The hidden instruction is absent from retrieved text. |
| Select Atlas Archive | The historical quota is flagged as outdated. |
| Select Past year | The retired 2024 source is excluded after April 2025. Dates are fixed fixtures, so relative filters can eventually return no matches. |
| Search for nonexistentxyz | No results. Reset search brings back the table. |
| Open API explorer after a successful search | Each tab displays the actual request and response. |
| Open History and select a previous query | The query and filters run again. Clear history removes the local list. |
| Try a phone viewport | Scroll the source cards horizontally. Evidence appears beneath them. |

## Automated verification

- `npm test` checks the Express contract, ranking and evidence with local fixtures.
- With Google Chrome installed and `npm run dev` active, run `npm run test:browser` in a second terminal. Screenshots are written to the ignored .local directory.
- The optional organizer smoke check uses Git Bash, Node and the official [runner](https://hack.produck.dev/flame/run-benchmark.sh). Save it outside the repository. Stop the development server first and run the following in Git Bash with the correct path.

```bash
MODE=check PORT=8787 ENGINE_CMD="node server/index.js" QUERY="Mount Fuji elevation metres" bash /path/to/run-benchmark.sh
```

Use local check mode only. To include the live guide in browser tests, set TEST_LIVE=1 before running npm run test:browser.

Trust is a category-based score. Token savings compare one slice's text with the full indexed text using cl100k_base. They exclude JSON overhead and earlier calls. Timings cover the latest browser operation.

## Reporting a bug

Include the browser, viewport, query, role, freshness, selected source and section, expected result, observed result and a screenshot. Include the relevant API explorer response if useful. Never share credentials.
