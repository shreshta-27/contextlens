# ContextLens · Search playground

This first module searches five fictional Atlas documents on your computer. It supports local testing of ranked results, section selection, table extraction and citation copying. It does not query the internet, accept login credentials or require MongoDB.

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

Use local check mode only. This module rejects external benchmark sources and accounts.

Trust is a category-based score. Token savings compare one slice's text with the full indexed text using cl100k_base. They exclude JSON overhead and earlier calls. Timings cover the latest browser operation.

## Reporting a bug

Include the browser, viewport, query, role, freshness, selected source and section, expected result, observed result and a screenshot. Include the relevant API explorer response if useful. Never share credentials.
