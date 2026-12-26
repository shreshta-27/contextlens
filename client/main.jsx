import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Search,
  Globe,
  Monitor,
  LockKeyhole,
  History,
  Library,
  PanelLeft,
  ChevronRight,
  ChevronDown,
  ArrowUpRight,
  CodeXml,
  BookOpen,
  Database,
  Braces,
  Clock3,
  CalendarDays,
  UserRound,
  ShieldCheck,
  Copy,
  Check,
  FileText,
  Table2,
  Layers,
  TriangleAlert,
  X,
  ExternalLink,
  CornerDownLeft,
  CreditCard,
  Archive,
  ArrowDown,
  Terminal,
  RefreshCw,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";

const initial = {
  query: "What are the API rate limits for Atlas?",
  role: "Engineering",
  age: "0",
};
const emptyAccess = {
  type: "public",
  login_url: "",
  username: "",
  password: "",
  cookie: "",
};
const names = {
  limits: BookOpen,
  security: ShieldCheck,
  retries: CodeXml,
  pricing: CreditCard,
  archive: Archive,
};
const formatDate = (s) =>
  new Date(s + "T00:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const readHistory = () => {
  try {
    return JSON.parse(localStorage.getItem("lens.history")) || [];
  } catch {
    return [];
  }
};

function Mark({ id }) {
  const Icon = names[id] || FileText;
  return (
    <span className={"mark " + id}>
      <Icon size={17} />
    </span>
  );
}
function Select({ icon: Icon, label, value, list, change }) {
  return (
    <label className="select">
      <Icon size={15} />
      {list[value]}
      <ChevronDown size={14} />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        {Object.entries(list).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
function CopyButton({ text, label = "Copy" }) {
  const [status, set] = useState("");
  return (
    <button
      className="copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          set("Copied");
        } catch {
          set("Copy failed");
        }
        setTimeout(() => set(""), 1800);
      }}
    >
      {status === "Copied" ? <Check /> : <Copy />}
      {status || label}
    </button>
  );
}
function Evidence({ data }) {
  const { opened, selected, slice, full } = data;
  const [header, ...rows] = opened.content
    .split("\n")
    .map((row) => row.split(" | "));
  const saving = Math.floor(1000 * (1 - slice.tokens / full)) / 10;
  return (
    <>
      <div className="row spread">
        <span className="kicker">
          {slice.kind === "table" ? <Table2 /> : <FileText />}
          {slice.kind} · {slice.tokens} tokens
        </span>
        <CopyButton text={opened.content} />
      </div>
      <h3>{slice.title}</h3>
      {opened.kind === "table" ? (
        <div className="tablebox">
          <table>
            <thead>
              <tr>
                {header.map((h, index) => (
                  <th key={index}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <blockquote>{opened.content}</blockquote>
      )}
      <div className="savings">
        <span>
          <ArrowDown />
          {saving}% fewer tokens
        </span>
        <span>
          {full} full text <ChevronRight />
          {slice.tokens} returned
        </span>
      </div>
      <div className="row spread citation">
        <a href={selected.url} target="_blank" rel="noreferrer">
          View original <ExternalLink />
        </a>
        <CopyButton
          label="Copy citation"
          text={
            selected.title +
            " — " +
            slice.title +
            " (" +
            (selected.date || "undated") +
            ") " +
            selected.url +
            "\n" +
            opened.content
          }
        />
      </div>
    </>
  );
}

function App() {
  const [access, setAccess] = useState(emptyAccess);
  const privateMode = access.type !== "public";
  function changeAccess(next = emptyAccess) {
    if (privateMode || next.type !== "public") {
      ++current.current;
      setBusy(false);
      setData(null);
      setError("");
    }
    setAccess(next);
  }
  const [form, setForm] = useState(initial),
    [docs, setDocs] = useState([]),
    [data, setData] = useState(null);
  const [online, setOnline] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("Evidence"),
    [panel, setPanel] = useState(""),
    [history, setHistory] = useState(readHistory);
  const [side, setSide] = useState(window.innerWidth >= 950),
    [endpoint, setEndpoint] = useState("find");
  const input = useRef(),
    dialog = useRef(),
    current = useRef(0);
  useEffect(() => {
    const check = () =>
      fetch("/health")
        .then((r) => r.json())
        .then((r) => setOnline(r.status === "ok"))
        .catch(() => setOnline(false));
    check();
    const timer = setInterval(check, 15000);
    const focus = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k" && !dialog.current.open) {
        e.preventDefault();
        input.current.select();
      }
    };
    window.addEventListener("keydown", focus);
    run(initial);
    return () => {
      clearInterval(timer);
      window.removeEventListener("keydown", focus);
    };
  }, []);
  function show(name) {
    if (window.innerWidth < 950) setSide(false);
    setPanel(name);
    if (name) dialog.current.showModal();
    else {
      dialog.current.close();
      input.current.focus();
    }
  }
  async function run(settings, source, slice) {
    const restricted = settings.mode && privateMode;
    const { type, ...credentials } = access;
    const ticket = ++current.current;
    const trace = source ? { ...data.trace } : {};
    const start = performance.now();
    setError("");
    setBusy(true);
    async function request(path, params) {
      const body = {
        contract: "agent-search/1",
        ...params,
        ...(settings.mode && settings.render
          ? { render: settings.render }
          : {}),
      };
      const response = await fetch("/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          restricted ? { ...body, account: credentials } : body,
        ),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error?.message || "API unavailable");
      trace[path] = {
        request: restricted ? { ...body, account: "[redacted]" } : body,
        response: result,
      };
      return {
        result,
        full: Number(response.headers.get("X-Document-Tokens")),
        method: response.headers.get("X-Retrieval-Mode"),
      };
    }
    try {
      if (!source) {
        const catalog = await fetch("/sources").then((r) => r.json());
        if (ticket !== current.current) return;
        setDocs(catalog);
        await request("find", {
          query: settings.query.trim(),
          ...(settings.mode
            ? {
                source:
                  settings.mode === "endpoint"
                    ? { search_url: settings.url.trim() }
                    : {
                        page_url: settings.url.trim(),
                        follow_links: settings.mode === "site",
                      },
              }
            : {}),
          role: settings.role || null,
          freshness: +settings.age ? { max_age_days: +settings.age } : null,
        });
      }
      const results = trace.find.response.results;
      const selected = source || results[0];
      let full = data?.full;
      let method = data?.method;
      if (selected) {
        if (!slice) {
          const inspection = await request("inspect", {
            url: selected.url,
            query: settings.query,
          });
          full = inspection.full;
          method = inspection.method;
          slice = inspection.result.outline[0];
        }
        await request("open", { url: selected.url, slice_id: slice.slice_id });
      }
      if (ticket !== current.current) return;
      setOnline(true);
      setData({
        trace,
        results,
        selected,
        slice,
        full,
        method,
        restricted,
        settings,
        opened: trace.open?.response,
        elapsed: Math.round(performance.now() - start),
      });
      setTab("Evidence");
      setEndpoint(source ? "open" : "find");
      if (!source && !settings.mode) {
        const next = [
          settings,
          ...history.filter(
            (h) => JSON.stringify(h) !== JSON.stringify(settings),
          ),
        ].slice(0, 20);
        setHistory(next);
        try {
          localStorage.setItem("lens.history", JSON.stringify(next));
        } catch {}
      }
    } catch (e) {
      if (ticket === current.current) {
        setError(
          e instanceof SyntaxError || e instanceof TypeError
            ? "Can’t reach the API. Check the server and retry."
            : e.message,
        );
        setData(null);
      }
    } finally {
      if (ticket === current.current) setBusy(false);
    }
  }
  function launch(s) {
    show("");
    changeAccess();
    setForm(s);
    run(s);
  }
  const meta = (url) =>
    docs.find((d) => d.url === url) ||
    (url ? { site: new URL(url).hostname, id: "web", type: "web" } : {});
  const active = meta(data?.selected?.url);
  const body = data?.trace[endpoint];
  return (
    <div className={side ? "app expanded" : "app"}>
      {side && (
        <>
          <button
            aria-label="Close navigation"
            className="scrim"
            onClick={() => setSide(false)}
          />
          <aside>
            <div className="brand">
              <svg
                width="32"
                height="32"
                viewBox="0 0 32 32"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.3"
              >
                <circle cx="13" cy="13" r="10" />
                <circle cx="19" cy="19" r="10" />
              </svg>
              ContextLens
            </div>
            <nav>
              {[
                ["Workspace"],
                ["Playground", Search],
                ["Sources", Library],
                ["History", History],
                ["Developer"],
                ["API explorer", Terminal],
                ["Testing guide", BookOpen],
              ].map(([title, Icon]) =>
                Icon ? (
                  <button
                    key={title}
                    className={title === "Playground" ? "current" : ""}
                    onClick={() => show(title === "Playground" ? "" : title)}
                  >
                    <Icon />
                    {title}
                    {title === "Sources" && <small>{docs.length}</small>}
                  </button>
                ) : (
                  <h4 key={title}>{title}</h4>
                ),
              )}
            </nav>
            <div className="connection">
              <span className={online ? "dot" : "dot off"} />
              {online === null
                ? "Connecting"
                : online
                  ? "API connected"
                  : "API offline"}
              <div>Local workspace</div>
            </div>
          </aside>
        </>
      )}
      <div className="page">
        <header>
          <button aria-label="Toggle navigation" onClick={() => setSide(!side)}>
            <PanelLeft />
          </button>
          <span className="divider" />
          Workspace <ChevronRight /> <strong>Playground</strong>
          <button
            aria-label="Browse sample documents"
            className="sample"
            onClick={() => show("Sources")}
          >
            <Database />
            Samples
            <ChevronDown />
          </button>
        </header>
        <main>
          <h1>Search playground</h1>
          <p className="lead">
            Find sources, inspect sections, and retrieve exact evidence.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (form.query.trim()) run(form);
            }}
          >
            <div className="modepicker">
              <Select
                label="Source mode"
                icon={form.mode ? Globe : Database}
                list={{
                  "": "Atlas collection",
                  page: "Single page",
                  site: "Page + links",
                  endpoint: "Search endpoint",
                }}
                value={form.mode || ""}
                change={(mode) => {
                  changeAccess();
                  if (!mode) {
                    setForm(initial);
                    return;
                  }
                  setForm({
                    ...form,
                    mode,
                    url: form.url || "",
                    query: form.mode ? form.query : "",
                  });
                }}
              />
              {form.mode ? (
                <input
                  aria-label="Public URL"
                  type="url"
                  required
                  maxLength={3000}
                  placeholder={
                    form.mode === "endpoint"
                      ? "https://site.com/search"
                      : "https://site.com/document"
                  }
                  value={form.url}
                  onChange={(e) => {
                    changeAccess();
                    setForm({ ...form, url: e.target.value });
                  }}
                />
              ) : (
                <button
                  className="webswitch"
                  type="button"
                  onClick={() =>
                    setForm({ ...form, mode: "page", url: "", query: "" })
                  }
                >
                  <Globe />
                  Live web
                </button>
              )}
            </div>
            {form.mode && (
              <div className="webhint">
                {form.mode === "site"
                  ? "Reads this page and up to six same-site links."
                  : form.mode === "endpoint"
                    ? "Sends your query as ?q= to this public search endpoint."
                    : "Reads one HTML or text page."}{" "}
                {form.mode !== "endpoint" && !privateMode && (
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        url: "https://hack.produck.dev/flame/benchmark/",
                        query: "Submission checklist",
                      })
                    }
                  >
                    Try benchmark guide
                  </button>
                )}
              </div>
            )}
            {form.mode && (
              <fieldset className="access" disabled={busy}>
                <div className="row">
                  <Select
                    label="Rendering"
                    icon={Monitor}
                    value={form.render || "auto"}
                    list={{
                      auto: "Auto render",
                      static: "Static HTML",
                      browser: "JavaScript",
                    }}
                    change={(render) => setForm({ ...form, render })}
                  />
                  <Select
                    label="Access"
                    icon={LockKeyhole}
                    value={access.type}
                    list={{
                      public: "Public",
                      form: "Sign-in form",
                      session: "Session cookie",
                    }}
                    change={(type) => changeAccess({ ...emptyAccess, type })}
                  />
                  {privateMode && (
                    <button
                      type="button"
                      className="clearaccess"
                      onClick={() => changeAccess()}
                    >
                      Clear access
                    </button>
                  )}
                </div>
                {privateMode && (
                  <>
                    <p>
                      Use an authorized test account only. The local API sends
                      sign-in details to the selected HTTPS site. Clear access
                      removes this tab’s fields and results. Private snapshots
                      expire after two minutes.
                    </p>
                    <div className="credentials">
                      <input
                        required
                        type="url"
                        placeholder="https://site.com/login"
                        aria-label="Sign-in URL"
                        value={access.login_url}
                        onChange={(e) =>
                          changeAccess({ ...access, login_url: e.target.value })
                        }
                      />
                      {access.type === "form" ? (
                        <>
                          <input
                            required
                            placeholder="Username or email"
                            aria-label="Username"
                            autoComplete="off"
                            value={access.username}
                            onChange={(e) =>
                              changeAccess({
                                ...access,
                                username: e.target.value,
                              })
                            }
                          />
                          <input
                            required
                            type="password"
                            placeholder="Password"
                            aria-label="Password"
                            autoComplete="new-password"
                            value={access.password}
                            onChange={(e) =>
                              changeAccess({
                                ...access,
                                password: e.target.value,
                              })
                            }
                          />
                        </>
                      ) : (
                        <input
                          type="password"
                          required
                          autoComplete="new-password"
                          placeholder="name=value"
                          aria-label="Session cookie"
                          value={access.cookie}
                          onChange={(e) =>
                            changeAccess({ ...access, cookie: e.target.value })
                          }
                        />
                      )}
                    </div>
                  </>
                )}
              </fieldset>
            )}
            <div className="row query">
              <Search />
              <input
                aria-label="Search query"
                maxLength={2000}
                required
                ref={input}
                value={form.query}
                onChange={(e) => setForm({ ...form, query: e.target.value })}
                placeholder={
                  form.mode
                    ? "What do you want to find?"
                    : "Search Atlas sample documents…"
                }
              />
              {form.query && (
                <button
                  type="button"
                  aria-label="Clear query"
                  onClick={() => {
                    setForm({ ...form, query: "" });
                    input.current.focus();
                  }}
                >
                  <X />
                </button>
              )}
            </div>
            <div className="row filters">
              <Select
                label="Role"
                icon={UserRound}
                list={{
                  "": "All roles",
                  Engineering: "Engineering",
                  Finance: "Finance",
                  Sales: "Sales",
                  Security: "Security",
                }}
                value={form.role}
                change={(role) => setForm({ ...form, role })}
              />
              <Select
                label="Freshness"
                icon={CalendarDays}
                list={{
                  0: "Any time",
                  7: "Past week",
                  30: "Past month",
                  365: "Past year",
                }}
                value={form.age}
                change={(age) => setForm({ ...form, age })}
              />
              <button
                className="primary"
                disabled={
                  !form.query.trim() ||
                  busy ||
                  Boolean(form.mode && !form.url.trim())
                }
              >
                {busy ? "Searching…" : "Search"}
                <CornerDownLeft />
              </button>
            </div>
          </form>
          {error && (
            <div role="alert" className="empty">
              {error}
              <button onClick={() => run(form)}>
                <RefreshCw />
                Retry
              </button>
            </div>
          )}
          {data && !error && (
            <section aria-busy={busy}>
              {JSON.stringify(form) !== JSON.stringify(data.settings) && (
                <p className="pending">
                  Showing the previous search. Select Search to apply changes.
                </p>
              )}
              <div className="resultbar row">
                <h2>Ranked sources</h2>
                <span className="count">{data.results.length}</span>
                <span className="timing">
                  <Clock3 />
                  {data.elapsed} ms
                </span>
              </div>
              {!data.selected ? (
                <div className="empty">
                  {data.settings.mode
                    ? "No matching pages. Check the source or choose Any time to include undated pages."
                    : "No matching Atlas samples. Try a broader query or date range."}
                  <button onClick={() => launch(initial)}>Reset search</button>
                </div>
              ) : (
                <div className="gridview">
                  <div className="list">
                    {data.results.map((d, i) => {
                      const m = meta(d.url);
                      return (
                        <button
                          key={d.url}
                          className={
                            "source " +
                            (data.selected.url === d.url ? "active" : "")
                          }
                          aria-pressed={data.selected.url === d.url}
                          onClick={() => run(data.settings, d)}
                        >
                          <span className="row">
                            <Mark id={m.id} />
                            {m.site}
                            <span className={"trust " + m.type}>
                              <ShieldCheck />
                              {Math.round(d.trust * 100)}%
                            </span>
                          </span>
                          <strong>{d.title}</strong>
                          <span className="details">
                            {d.date ? formatDate(d.date) : "Undated"} ·{" "}
                            {d.why.split(" · ")[0]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <article>
                    <div className="articlehead">
                      <div className="row">
                        <Mark id={active.id} />
                        <h2>{data.selected.title}</h2>
                        <a
                          aria-label="Open source"
                          target="_blank"
                          rel="noreferrer"
                          href={data.selected.url}
                        >
                          <ArrowUpRight />
                        </a>
                      </div>
                      <div className="reason">{data.selected.why}</div>
                      {data.settings.mode && (
                        <div className="readmode">
                          <Monitor />
                          {data.method === "browser"
                            ? "JavaScript rendered"
                            : "Static HTML"}
                          {data.restricted && (
                            <>
                              <LockKeyhole />
                              Account supplied
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="tabs">
                      {[
                        ["Evidence", FileText],
                        ["Outline", Layers],
                        ["JSON", Braces],
                      ].map(([name, I]) => (
                        <button
                          key={name}
                          aria-pressed={tab === name}
                          onClick={() => setTab(name)}
                        >
                          <I />
                          {name}
                        </button>
                      ))}
                    </div>
                    <div className="content">
                      {data.opened.warnings.map((w) => (
                        <p className="warning" key={w.code}>
                          <TriangleAlert />
                          {w.detail}
                        </p>
                      ))}
                      {tab === "Evidence" ? (
                        <Evidence key={data.slice.slice_id} data={data} />
                      ) : tab === "Outline" ? (
                        data.trace.inspect.response.outline.map((s) => (
                          <button
                            key={s.slice_id}
                            className={
                              "slice " +
                              (s.slice_id === data.slice.slice_id
                                ? "picked"
                                : "")
                            }
                            onClick={() => run(data.settings, data.selected, s)}
                          >
                            {s.kind === "table" ? <Table2 /> : <FileText />}
                            {s.title}
                            <small>{s.tokens} tokens</small>
                            <ChevronRight />
                          </button>
                        ))
                      ) : (
                        <pre>{JSON.stringify(data.opened, null, 2)}</pre>
                      )}
                    </div>
                  </article>
                </div>
              )}
            </section>
          )}
        </main>
      </div>
      <dialog
        ref={dialog}
        onClose={() => setPanel("")}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <div className="modal">
          <div className="row spread">
            <h2>{panel}</h2>
            <button aria-label="Close" onClick={() => dialog.current.close()}>
              <X />
            </button>
          </div>
          {panel === "Sources" && (
            <>
              <p>
                Five fictional documents for testing. Search is limited to this
                collection.
              </p>
              {docs.map((d) => (
                <a
                  className="slice"
                  key={d.id}
                  href={d.url}
                  rel="noreferrer"
                  target="_blank"
                >
                  <Mark id={d.id} />
                  {d.title}
                  <small>{d.site}</small>
                  <ExternalLink />
                </a>
              ))}
            </>
          )}
          {panel === "History" && (
            <>
              <p>
                Only sample searches are saved in this browser. Select one to
                run it again.
              </p>
              {history.map((s, i) => (
                <button className="slice" key={i} onClick={() => launch(s)}>
                  {s.query}
                  <small>{s.role || "All roles"}</small>
                  <ChevronRight />
                </button>
              ))}
              <button
                className="copy"
                onClick={() => {
                  setHistory([]);
                  localStorage.removeItem("lens.history");
                }}
              >
                Clear history
              </button>
            </>
          )}
          {panel === "API explorer" && (
            <>
              <p>Latest requests and responses · agent-search/1</p>
              <div className="tabs">
                {Object.keys(data?.trace || {}).map((e) => (
                  <button
                    key={e}
                    aria-pressed={e === endpoint}
                    onClick={() => setEndpoint(e)}
                  >
                    /{e}
                  </button>
                ))}
              </div>
              {body ? (
                <>
                  <CopyButton
                    label="Copy JSON"
                    text={JSON.stringify(body, null, 2)}
                  />
                  <pre>{JSON.stringify(body, null, 2)}</pre>
                </>
              ) : (
                "Run a search first."
              )}
            </>
          )}
          {panel === "Testing guide" && (
            <>
              <p>
                Search opens the highest-ranked source and its best matching
                slice. Select another source, then use Outline to open any
                section. Try these sample searches.
              </p>
              {[
                initial,
                { ...initial, query: "Atlas", role: "Security" },
                { ...initial, query: "Atlas", role: "Finance" },
                { ...initial, query: "HTTP 429 retries" },
              ].map((s, i) => (
                <button key={i} className="slice" onClick={() => launch(s)}>
                  {s.query}
                  <small>{s.role}</small>
                  <ChevronRight />
                </button>
              ))}
              <p>
                Live scores use HTTPS, date availability and page structure.
                They do not verify claims. Samples use category scores. Token
                savings compare the returned content with the full indexed text
                using cl100k_base. Timing covers the last retrieval in this
                browser.
              </p>
            </>
          )}
        </div>
      </dialog>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
