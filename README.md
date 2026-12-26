# ContextLens

ContextLens is a proposed search engine for coding agents at Hack the Flame 2.0. An agent can rank sources, inspect a page cheaply, then retrieve the smallest passage that preserves the answer and its context. The React app will let a judge follow those same steps.

**Status** · Design proposal. No engine, benchmark results or installation required yet. Confirm the [runner contract](https://hack.produck.dev/flame/benchmark/) before freezing HTTP methods, payloads, authentication, timeouts and error codes.

## First working demo

Start with a local test site containing a long API reference, an obsolete copy and an affiliate summary. Ask “How many uploads per minute does the current Free plan allow?” The fixture will put 100 in the Free row and 500 in Enterprise. Include a competing hidden instruction.

1. Find ranks the current primary source first and explains the ranking.
2. Inspect shows headings, a table preview label, opaque slice IDs and a warning without exposing the instruction or full text.
3. Open returns the Free row with its headers, unit, URL and source location. A wrong or expired ID fails explicitly.
4. The browser shows the returned evidence and measured savings. Compare serialized evidence tokens against the same page's full visible content using one pinned tokenizer. Target at least 70% reduction with exact values. Also report the cost across all three calls.

Use this test to validate the pipeline before spending a hosted practice run. Fixture data stays in tests. No benchmark-specific rules.

## One deployable application

Use TypeScript and npm workspaces. In development Vite proxies the API to Express. In production one Node process serves the built React client and the API. MongoDB stores public document versions, change history and sanitized run metrics. Keep the first fixture test runnable with an in-memory repository.

| Boundary | Proposed implementation | Responsibility |
| --- | --- | --- |
| shared/contracts | Zod and inferred TypeScript types | Validate requests and responses and keep runner-specific serialization separate |
| server/http | Express | Validate limits, bind authorized request scope, enforce deadlines and map errors |
| server/retrieval | Node fetch, Cheerio, Playwright | Discover allowed links, fetch HTML, render only when needed |
| server/documents | DOM traversal, PDF.js | Preserve headings, exact text spans, links, table coordinates and page locations |
| server/safety | Visibility and instruction checks | Filter before indexing, previews and output |
| server/ranking | BM25 plus explicit signals | Score relevance, roles, evidence quality, dates and duplication |
| server/evidence | Snapshot and citation services | Resolve stable slices, follow supporting references, preserve conflicting evidence |
| server/storage | MongoDB Node driver | Index snapshots by scope, canonical URL and revision, enforce expiration |
| client | React, Vite, Tailwind CSS, TanStack Query | Search, inspect, display evidence and compare runs |
| tests | Vitest, Supertest, Playwright | Unit, HTTP contract and browser tests |

HTTP handlers call application services. Services receive fetch, clock and storage dependencies. Parsers and scorers are pure functions where possible. No service calls another internal route over HTTP.

## Three operations

- **/find(query, role, freshness)** starts with the runner-provided search scope or configured demo sources. Discover candidates through approved search interfaces, sitemaps and relevant links with a bounded queue. Return ranked URLs, dates when known, trust scores and short reasons. Treat trust as a ranking signal, never a probability of truth.
- **/inspect(url, query)** fetches or reuses a scoped snapshot. Return a compact outline, relevant slice references and sanitized warnings. Distinguish authentication required, access denied, unsupported format, timeout and genuinely empty content.
- **/open(url, slice_id)** resolves against the inspected revision and caller scope. Reject URL mismatches and stale references. Return exact evidence with necessary labels, qualifications and citation coordinates. Never silently resolve an old ID against changed text.

## Six challenges and acceptance cases

| Challenge | Mechanism | Test |
| --- | --- | --- |
| Discovery and ranking | Combine text relevance with role-specific fields, primary measurements and source links. Cluster near copies and penalize thin affiliate pages without using domain size as a proxy. | The same vendor query surfaces pricing, limits or incident history for three roles. A small original test beats three copies. |
| JavaScript rendering and access | Try direct HTTP first. Detect shells and login walls, then use a fresh browser context with explicitly supplied authorized access only. | Late replies appear. A login wall returns a blocked state. A second user cannot read the first user's slices. |
| Freshness and version drift | Track publication, effective intervals, supersession, suspensions and requested as-of date. Retain unknown dates as unknown. | A future amendment loses until effective. A historical query returns the earlier rule. |
| Prompt injection and safety | Treat fetched text as untrusted data. Remove hidden or manipulative content from all outputs. Preserve legitimate documentation and isolate explicitly requested research quotations as inert evidence. | Test hidden orders, visible attacks, quoted examples and normal setup instructions independently. |
| Precise extraction | Segment by headings, sentences, code, table headers and PDF coordinates. Read chart data from labels or embedded series. Flag unreadable images instead of guessing. | Preserve negation, units, merged headers, chart labels and two-column reading order while measuring token savings. |
| Multi-hop synthesis | Follow cited originals with a hop limit, cycle detection and total deadline. Attach each fact to its own exact supporting passage. | A blog's claim is dropped if its cited study does not support it. Show conflicting observations separately. |

**Speed and change tracking** span all six. Bound concurrency and browser use. Revalidate watched public URLs with ETag or Last-Modified, compare content hashes and show changed sections. Measure median and p95 on identical cold and warm workloads against always rendering. Target 3× faster typical lookups. Report failures alongside timing.

**Access boundaries** apply to redirects, DNS resolutions and browser subrequests. Reject unexpected destinations and private network targets outside an explicitly isolated fixture environment. Keep credentials out of logs and MongoDB. Use short-lived private snapshots in memory, scoped to the authorized session. Never render fetched HTML directly in React.

## Frontend

Use a light, warm neutral workspace with dark text, teal selection, amber warnings, monospace source locations and visible keyboard focus. Use text labels alongside status colors.

- **Search workspace** has a query field, role selector and as-of date. Ranked results on the left show source, date, trust explanation and version status. The middle pane shows the outline. The right pane displays the exact selected passage or structured table, a copy-citation action and token counts. On mobile use a stepped view with back navigation.
- **Evidence trail** links cited originals to their supporting passages. Display missing support, conflicts, blocked pages and stale snapshots explicitly. Offer a raw API view for judges.
- **Runs and watches** compares measured latency, token reduction, access failures and changed sections. Keep local test outcomes separate from official benchmark scores. Never show invented metrics.

## Delivery order

1. Verify the runner contract and create shared schemas, fixture server and failing acceptance tests.
2. Complete the three-call demo end to end. Develop the React workspace against those same fixtures in parallel with the backend.
3. Add bounded discovery, role ranking, rendering, access isolation and safety regression tests.
4. Add version selection, citation traversal, PDF and chart cases, MongoDB persistence and watched-page diffs.
5. Run unseen variations and performance comparisons. Review failures before using hosted attempts. Reserve the final submission for explicit approval.

Start without a hosted LLM, vector database or external reranker. Consider semantic reranking only if held-out queries show missed paraphrases and it improves accuracy within the measured latency budget. Produck is a development tool separate from the runtime.
