# ContextLens

ContextLens is a JavaScript retrieval engine for agents. Express exposes three operations. React provides a playground for inspecting the same requests, results and evidence.

## Run on your computer

Install Node.js 22.12 or newer and Google Chrome. From the repository root:

```sh
npm run setup
npm test
npm run dev
```

Open [the playground](http://127.0.0.1:5173). The API listens on port 8787. The root package holds convenience scripts. React pages, components and browser tests are in `frontend/`. Express routes, controllers, retrieval modules and API tests are in `backend/`. Each package installs its own dependencies.

## How evaluation works

The organizer's runner starts the local backend with `ENGINE_CMD="node backend/index.js"`. The agent searches with `POST /find`, lists addressable sections with `POST /inspect`, then retrieves a selected section with `POST /open`. The grader checks task-specific facts, citations, warnings or result ordering. A successful API call can still return insufficient evidence.

- **Check** exercises the three endpoints locally.
- **Practice** starts a scored organizer evaluation and uses a team attempt.
- **Final** submits the judging run.

For reproducible local checks and expected results, see [TESTING.md](TESTING.md). For the current task set and runner, use the [official guide](https://hack.produck.dev/flame/benchmark/).
