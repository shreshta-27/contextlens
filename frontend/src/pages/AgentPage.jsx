import { useEffect, useState } from "react";
import {
  Sparkles,
  CornerDownLeft,
  ArrowDown,
  ArrowRight,
  Clock3,
  ExternalLink,
  Search,
  Layers,
  FileText,
  TriangleAlert,
  UserRound,
  Globe,
  Database,
  ChevronDown,
  ChevronRight,
  KeyRound,
  Cpu,
  Coins,
  CheckCircle2,
  TrainFront,
  Gauge,
  Trash2,
  X,
} from "lucide-react";
import { Select, CopyButton } from "../components/UI.jsx";

const SAMPLES = [
  {
    label: "Cloudflare Workers (Finance)",
    query: "Cloudflare Workers paid plan monthly price, included requests, CPU limits, and excess pricing",
    mode: "web",
    role: "Finance",
  },
  {
    label: "PostgreSQL 18 numeric",
    query: "PostgreSQL 18 numeric types table storage size range real double precision",
    mode: "web",
    role: "",
  },
  {
    label: "Miranda v. Arizona",
    query: "Miranda v. Arizona 384 U.S. 436 (1966) majority opinion warning of right to remain silent explanation of use in court",
    mode: "web",
    role: "",
  },
  {
    label: "Atlas API limits (local)",
    query: "What are the API rate limits for Atlas Free and Enterprise plans?",
    mode: "atlas",
    role: "Engineering",
  },
];

const SERVER_MODELS = {
  "openai/gpt-oss-120b": "GPT-OSS 120B (Reasoning)",
  "openai/gpt-oss-20b": "GPT-OSS 20B (Fast)",
  "qwen/qwen3.8-27b": "Qwen 3.8 27B",
};

const STAGES = [
  { id: "find", label: "Discover", cmd: "/find", Icon: Search },
  { id: "inspect", label: "Inspect", cmd: "/inspect", Icon: Layers },
  { id: "open", label: "Extract", cmd: "/open", Icon: FileText },
  { id: "llm", label: "Reason", cmd: "LLM", Icon: Cpu },
];

const RUNS_STORAGE_KEY = "lens.agentRuns";

function readSessionRuns() {
  try {
    const parsed = JSON.parse(localStorage.getItem(RUNS_STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function calcMedian(nums) {
  if (!nums.length) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

function detectKeyLabel(key) {
  const k = (key || "").trim();
  if (!k) return null;
  if (k.startsWith("gsk_")) return { id: "groq", name: "Groq", defaultModel: "openai/gpt-oss-120b" };
  if (k.startsWith("AIza")) return { id: "gemini", name: "Gemini", defaultModel: "gemini-2.5-flash" };
  if (k.startsWith("sk-or-")) return { id: "openrouter", name: "OpenRouter", defaultModel: "openai/gpt-4o-mini" };
  if (k.startsWith("xai-")) return { id: "xai", name: "xAI Grok", defaultModel: "grok-3-mini" };
  if (k.startsWith("sk-")) return { id: "openai", name: "OpenAI", defaultModel: "gpt-4o-mini" };
  return { id: "groq", name: "Custom", defaultModel: "" };
}

function fmtUsd(val) {
  if (!val) return "$0.0000";
  return val < 0.001 ? `$${val.toFixed(6)}` : `$${val.toFixed(4)}`;
}

export default function AgentPage() {
  const [status, setStatus] = useState(null);
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState("web");
  const [url, setUrl] = useState("");
  const [role, setRole] = useState("");
  const [keyMode, setKeyMode] = useState("server");
  const [customKey, setCustomKey] = useState("");
  const [model, setModel] = useState("openai/gpt-oss-120b");
  const [customModel, setCustomModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [liveStage, setLiveStage] = useState("idle");
  const [liveText, setLiveText] = useState("Ready to run retrieval train");
  const [liveSteps, setLiveSteps] = useState([]);
  const [result, setResult] = useState(null);
  const [expanded, setExpanded] = useState({});
  const [sessionRuns, setSessionRuns] = useState(readSessionRuns);

  const detectedByok = detectKeyLabel(customKey);

  useEffect(() => {
    fetch("/agent/status")
      .then((r) => r.json())
      .then((info) => {
        setStatus(info);
        if (info?.model && SERVER_MODELS[info.model]) setModel(info.model);
      })
      .catch(() => setStatus({ configured: false }));
  }, []);

  function recordRun(payload, data) {
    const entry = {
      id: Date.now(),
      question: payload.question.slice(0, 120),
      replyTokens: data.metrics?.replyTokens ?? data.metrics?.openedTokens ?? 0,
      openedTokens: data.metrics?.openedTokens ?? 0,
      fullTokens: data.metrics?.fullDocumentTokens ?? 0,
      savingsPercent: data.metrics?.savingsPercent ?? 0,
      elapsedMs: data.elapsedMs,
    };
    const next = [entry, ...sessionRuns].slice(0, 60);
    setSessionRuns(next);
    try {
      localStorage.setItem(RUNS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore storage quota errors */
    }
  }

  function clearRuns() {
    setSessionRuns([]);
    try {
      localStorage.removeItem(RUNS_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }

  async function ask(e) {
    if (e) e.preventDefault();
    if (!question.trim() || busy) return;
    if (keyMode === "byok" && !customKey.trim()) {
      setError("Paste your LLM API key or switch back to Built-in Groq Key.");
      return;
    }

    setError("");
    setBusy(true);
    setResult(null);
    setLiveSteps([]);
    setExpanded({});
    setLiveStage("llm");
    setLiveText("Connecting to agent…");

    const payload = {
      question: question.trim(),
      role: role || null,
      model: keyMode === "byok" ? customModel.trim() || undefined : model,
      ...(keyMode === "byok"
        ? { apiKey: customKey.trim(), provider: detectedByok?.id || null }
        : {}),
      ...(mode === "atlas" ? { collection: "atlas" } : {}),
      ...(mode === "page" && url.trim() ? { source: { page_url: url.trim() } } : {}),
      ...(mode === "endpoint" && url.trim() ? { source: { search_url: url.trim() } } : {}),
    };

    try {
      const res = await fetch("/agent/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error?.message || "Agent request failed.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() || "";

        for (const block of blocks) {
          const eventMatch = block.match(/^event:\s*(.+)$/m);
          const dataMatch = block.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;
          const ev = eventMatch[1].trim();
          const data = JSON.parse(dataMatch[1]);

          if (ev === "status") {
            setLiveStage(data.stage === "thinking" ? "llm" : data.stage || "llm");
            setLiveText(data.label || "Working…");
          } else if (ev === "tool_start") {
            setLiveStage(data.stage || "find");
            setLiveText(
              data.stage === "find"
                ? `Searching: "${(data.args?.query || "").slice(0, 36)}"`
                : data.stage === "inspect"
                  ? "Inspecting section outline…"
                  : "Opening best slice…",
            );
          } else if (ev === "step") {
            setLiveSteps((prev) => [...prev, data]);
          } else if (ev === "done") {
            setResult(data);
            recordRun(payload, data);
            setLiveStage("done");
            setLiveText(`Finished in ${data.elapsedMs} ms`);
          } else if (ev === "error") {
            throw new Error(data.message || "Agent stream error.");
          }
        }
      }
    } catch (err) {
      setError(err.message);
      setLiveStage("error");
      setLiveText(err.message);
    } finally {
      setBusy(false);
    }
  }

  const activeIdx =
    liveStage === "done"
      ? 3
      : Math.max(
          0,
          STAGES.findIndex((s) => s.id === liveStage),
        );
  const trainPercent =
    liveStage === "idle" ? 0 : liveStage === "done" ? 100 : Math.min(92, 16 + activeIdx * 26);

  const displaySteps = result?.trace || liveSteps;
  const metrics = result?.metrics;
  const compressionRatio =
    metrics?.fullDocumentTokens > 0
      ? Math.max(4, Math.round((metrics.openedTokens / metrics.fullDocumentTokens) * 100))
      : 0;
  const sessionMedianReply = calcMedian(sessionRuns.map((r) => r.replyTokens));

  return (
    <div className="agentlayout">
      <div className="agentleft">
        <div className="row spread agenthead">
          <div>
            <h1>Ask AI Agent</h1>
            <p className="lead">
              Paste any Hack the Flame practice question or web query — watch the LLM drive ContextLens live and track median reply tokens.
            </p>
          </div>
          {status && (
            <span className={"agentpill " + (status.configured || customKey.trim() ? "ready" : "off")}>
              <Sparkles size={14} />
              {keyMode === "byok"
                ? detectedByok
                  ? `BYOK · ${detectedByok.name}`
                  : "Enter BYOK"
                : status.configured
                  ? `Server · ${status.provider?.toUpperCase()}`
                  : "Key missing"}
            </span>
          )}
        </div>

        <div className="byokbox">
          <div className="row spread byoktabs">
            <span className="kicker">
              <KeyRound size={13} />
              LLM Key Mode
            </span>
            <div className="segmented">
              <button
                type="button"
                className={keyMode === "server" ? "active" : ""}
                onClick={() => setKeyMode("server")}
              >
                Built-in Groq Key
              </button>
              <button
                type="button"
                className={keyMode === "byok" ? "active" : ""}
                onClick={() => setKeyMode("byok")}
              >
                Bring Your Own Key
              </button>
            </div>
          </div>

          {keyMode === "byok" ? (
            <div className="byokfields">
              <input
                type="password"
                aria-label="Bring your own LLM API key"
                autoComplete="new-password"
                placeholder="Paste Groq (gsk_...), Gemini (AIza...), OpenAI (sk-...), or xAI (xai-...) key"
                value={customKey}
                onChange={(e) => setCustomKey(e.target.value)}
              />
              <input
                type="text"
                aria-label="Custom model override"
                placeholder={
                  detectedByok?.defaultModel
                    ? `Model (${detectedByok.defaultModel})`
                    : "Optional model ID"
                }
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
              />
            </div>
          ) : (
            <div className="byoknote">
              Using server-side <strong>Groq</strong> key from <code>backend/.env</code> (never exposed to browser).
            </div>
          )}
        </div>

        <form onSubmit={ask}>
          <div className="modepicker">
            <Select
              label="Knowledge scope"
              icon={mode === "atlas" ? Database : Globe}
              list={{
                web: "Live Web (Default)",
                atlas: "Atlas samples",
                page: "Specific URL",
                endpoint: "Search endpoint",
              }}
              value={mode}
              change={(m) => setMode(m)}
            />
            {keyMode === "server" && (
              <Select
                label="Model"
                icon={Sparkles}
                list={SERVER_MODELS}
                value={model}
                change={(m) => setModel(m)}
              />
            )}
            <Select
              label="Agent role"
              icon={UserRound}
              list={{
                "": "All roles",
                Engineering: "Engineering",
                Finance: "Finance",
                Security: "Security",
                Sales: "Sales",
              }}
              value={role}
              change={(r) => setRole(r)}
            />
            {(mode === "page" || mode === "endpoint") && (
              <input
                type="url"
                required
                aria-label="Target URL"
                placeholder={
                  mode === "endpoint"
                    ? "https://search-....sites.hack.produck.dev/"
                    : "https://example.com/docs"
                }
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            )}
          </div>

          <div className="promptbox">
            <div className="row spread prompttop">
              <span className="kicker">
                <Sparkles size={13} />
                Paste practice prompt or custom question
              </span>
              {question && (
                <button type="button" className="cleartext" onClick={() => setQuestion("")}>
                  <X size={13} />
                  Clear
                </button>
              )}
            </div>
            <textarea
              aria-label="Ask AI Agent question"
              rows={3}
              maxLength={2000}
              required
              placeholder="Paste any full Hack the Flame practice prompt or question here (e.g., Per The Boeing Company's FY2018 Form 10-K...) — press Ctrl+Enter or click Ask Agent"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  ask(e);
                }
              }}
            />
            <div className="row spread promptfooter">
              <div className="webhint inlinehints">
                <span>Quick fill:</span>
                {SAMPLES.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => {
                      setQuestion(s.query);
                      setMode(s.mode);
                      setUrl(s.url || "");
                      setRole(s.role || "");
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <button
                className="primary"
                disabled={
                  busy || !question.trim() || ((mode === "page" || mode === "endpoint") && !url.trim())
                }
              >
                {busy ? "Running…" : "Ask Agent"}
                <CornerDownLeft />
              </button>
            </div>
          </div>
        </form>

        {error && (
          <div role="alert" className="empty">
            <TriangleAlert />
            {error}
          </div>
        )}

        {result && (
          <div className="agentresultsstack">
            <div className="card3d answerpanel">
              <div className="row spread">
                <span className="kicker">
                  <Sparkles size={13} />
                  {result.provider} · {result.model} · {result.keySource === "byok" ? "BYOK" : "Server Key"}
                </span>
                <div className="row">
                  <span className="timing">
                    <Clock3 size={14} />
                    {result.elapsedMs} ms
                  </span>
                  <CopyButton text={result.answer} />
                </div>
              </div>
              <div className="answerbody">{result.answer}</div>
              {result.citations?.length > 0 && (
                <div className="citationslist">
                  {result.citations.map((c) => (
                    <a key={c.url} href={c.url} target="_blank" rel="noreferrer">
                      {c.title}
                      <ExternalLink size={13} />
                    </a>
                  ))}
                </div>
              )}
            </div>

            {metrics && (
              <div className="card3d costcard">
                <div className="row spread">
                  <span className="kicker">
                    <Coins size={13} />
                    Benchmark Reply Tokens & Cost Breakdown
                  </span>
                  <span className="savingchip">
                    <ArrowDown size={13} />
                    {metrics.savingsPercent}% context reduced
                  </span>
                </div>

                <div className="costbars">
                  <div className="barrow">
                    <span>Without ContextLens (Full Pages)</span>
                    <strong>{metrics.fullDocumentTokens.toLocaleString()} tok</strong>
                  </div>
                  <div className="trackbar">
                    <div className="fillraw" style={{ width: "100%" }} />
                  </div>
                  <div className="barrow">
                    <span>With ContextLens (Opened Slices / Benchmark Reply Total)</span>
                    <strong>
                      {metrics.openedTokens.toLocaleString()} open /{" "}
                      {(metrics.replyTokens ?? metrics.openedTokens).toLocaleString()} reply tok
                    </strong>
                  </div>
                  <div className="trackbar">
                    <div className="fillsaved" style={{ width: `${Math.min(100, compressionRatio)}%` }} />
                  </div>
                </div>

                <div className="metricgrid">
                  <div>
                    <small>Benchmark Reply Tokens</small>
                    <strong>{(metrics.replyTokens ?? metrics.openedTokens).toLocaleString()}</strong>
                  </div>
                  <div>
                    <small>LLM Prompt + Completion</small>
                    <strong>{(metrics.llmTokens?.total || 0).toLocaleString()}</strong>
                  </div>
                  <div>
                    <small>Est. Actual Cost</small>
                    <strong>{fmtUsd(metrics.cost?.actualCostUsd)}</strong>
                  </div>
                  <div>
                    <small>Est. Raw Cost</small>
                    <strong>{fmtUsd(metrics.cost?.rawCostUsd)}</strong>
                  </div>
                  <div>
                    <small>Est. Saved</small>
                    <strong className="savedusd">{fmtUsd(metrics.cost?.costSavedUsd)}</strong>
                  </div>
                </div>
                <p className="costfootnote">
                  Benchmark <strong>replyTokens</strong> counts total JSON tokens returned across <code>/find</code> + <code>/inspect</code> + <code>/open</code>; target median &lt; 600.
                </p>
              </div>
            )}
          </div>
        )}

        <div className="card3d sessioncard">
          <div className="row spread">
            <span className="kicker">
              <Gauge size={13} />
              Session Median Calculator ({sessionRuns.length} run{sessionRuns.length === 1 ? "" : "s"})
            </span>
            <div className="row">
              <span className={"savingchip " + (sessionMedianReply > 700 ? "warnchip" : "")}>
                Median reply: {sessionMedianReply.toLocaleString()} tok
              </span>
              {sessionRuns.length > 0 && (
                <button type="button" className="cleartext" onClick={clearRuns}>
                  <Trash2 size={13} />
                  Clear
                </button>
              )}
            </div>
          </div>
          {sessionRuns.length === 0 ? (
            <p className="byoknote">
              Run multiple practice prompts here to track per-question <strong>replyTokens</strong> and your live median score.
            </p>
          ) : (
            <div className="runhistorylist">
              {sessionRuns.slice(0, 10).map((r) => (
                <div className="runrow" key={r.id}>
                  <span className="runq">{r.question}</span>
                  <span className="runtok">
                    {r.replyTokens} reply ({r.openedTokens} open)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <section className="trainpanel" aria-label="Live retrieval pipeline">
        <div className="trainstage3d">
          <div className="row spread trainhead">
            <span className="kicker">
              <TrainFront size={14} />
              Live Retrieval Train
            </span>
            <span className={"livebadge " + (busy ? "pulse" : liveStage === "done" ? "done" : "")}>
              <ArrowRight size={13} />
              {liveText}
            </span>
          </div>

          <div className="railwrap">
            <div className="railtrack">
              <div className="railfill" style={{ width: `${trainPercent}%` }} />
              {busy && (
                <div className="trainshuttle" style={{ left: `${Math.max(6, trainPercent - 8)}%` }}>
                  <TrainFront size={15} />
                </div>
              )}
            </div>

            <div className="stations">
              {STAGES.map((st, idx) => {
                const Icon = st.Icon;
                const isActive = busy && liveStage === st.id;
                const isDone = liveStage === "done" || (busy && idx < activeIdx);
                return (
                  <div key={st.id} className="stationwrap">
                    <div
                      className={
                        "station " + (isActive ? "active" : isDone ? "done" : "")
                      }
                    >
                      <span className="stationdot">
                        {isDone && !isActive ? <CheckCircle2 size={14} /> : <Icon size={14} />}
                      </span>
                      <strong>{st.label}</strong>
                      <small>{st.cmd}</small>
                    </div>
                    {idx < STAGES.length - 1 && (
                      <ArrowRight className={"arrowhop " + (isActive ? "moving" : "")} size={15} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="traincars">
            <div className="row spread">
              <h2>
                Pipeline cars
                <span className="count">{displaySteps.length}</span>
              </h2>
              {busy && <span className="streamingdot">Streaming live</span>}
            </div>

            {displaySteps.length === 0 ? (
              <div className="emptytrain">
                Paste a question and click <strong>Ask Agent</strong> to watch retrieval cars arrive live (`/find` → `/inspect` → `/open`).
              </div>
            ) : (
              <div className="traceitems">
                {displaySteps.map((step) => {
                  const Icon =
                    step.tool === "find" ? Search : step.tool === "inspect" ? Layers : FileText;
                  const open = !!expanded[step.step];
                  return (
                    <div className="tracestep car3d" key={step.step}>
                      <button
                        type="button"
                        className="tracehead"
                        onClick={() => setExpanded({ ...expanded, [step.step]: !open })}
                      >
                        <span className={"tooltag " + step.tool}>
                          <Icon size={13} />/{step.tool}
                        </span>
                        <strong>{step.summary}</strong>
                        <span className="timing">{step.ms} ms</span>
                        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </button>
                      {open && (
                        <div className="tracedetail">
                          {step.content && <blockquote>{step.content}</blockquote>}
                          <pre>
                            {JSON.stringify(step.results || step.outline || step.args, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
