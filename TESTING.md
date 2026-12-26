# ContextLens · Search playground and live retrieval

The default collection searches five fictional Atlas documents on your computer. Live web mode reads public documents on demand. Neither mode needs MongoDB or API keys.

## Live web checks

1. Click **Live web**, **Try benchmark guide**, then **Search**. Expect a result from hack.produck.dev. Select **Outline** and open a practice prompt. Check the citation against the original page.
2. Switch **Public page** to **Page + links**. Search again to rank the starting page and up to six same-origin links. Inaccessible links may be skipped.
3. Use **Search endpoint** with a public GET search URL. The API sets the q parameter and accepts HTML anchors, JSON result arrays, or objects with results or items arrays. Only same-origin links are fetched. Confirm source.search_url in the API explorer.
4. Try http://127.0.0.1/ in Public page mode. Expect an explicit rejection. Try a login-only page or an unsupported file and check the error state.
5. Return to **Atlas collection** and run the original smoke cases below. History only stores sample searches. Do not supply secrets or signed URLs. Queries in endpoint mode go to the selected website.

The live reader handles static HTML and UTF-8 text on standard HTTP(S) ports. JavaScript rendering, private sessions, PDFs and general web indexing are outside this module. A source may be undated. Date filters exclude unknown dates. The server keeps up to 40 snapshots in memory for five minutes of reuse. Search again to refresh stale evidence. Each download is capped at 1 MB. The live score uses basic metadata and does not verify facts.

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
MODE=check PORT=8787 ENGINE_CMD="node server/index.js" QUERY="Atlas API rate limits" bash /path/to/run-benchmark.sh
```

Use local check mode only. To include the live guide in browser tests, set TEST_LIVE=1 before running npm run test:browser. Account access remains unsupported.

Trust is a category-based score. Token savings compare one slice's text with the full indexed text using cl100k_base. They exclude JSON overhead and earlier calls. Timings cover the latest browser operation.

## Reporting a bug

Include the browser, viewport, query, role, freshness, selected source and section, expected result, observed result and a screenshot. Include the relevant API explorer response if useful. Never share credentials.
