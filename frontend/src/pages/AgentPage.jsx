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
    label: "Cloudflare Workers",
    query: "Cloudflare Workers paid plan monthly price, included requests, CPU limits, and excess pricing",
    mode: "web",
    role: "Finance",
  },
  {
    label: "PostgreSQL 18",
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
    label: "Atlas limits",
    query: "What are the API rate limits for Atlas Free and Enterprise plans?",
    mode: "atlas",
    role: "Engineering",
  },
];

const FALLBACK_OTARI_MODELS = {
  "alibaba/qwen3-235b-a22b-instruct-2507": "Qwen3 235B (Otari Fast)",
  "alibaba/qwen3-30b-a3b-instruct-2507": "Qwen3 30B (Ultra Fast)",
  "deepseek/deepseek-v3.1": "DeepSeek V3.1",
  "google/gemini-2.5-flash": "Gemini 2.5 Flash",
};

const FALLBACK_GROQ_MODELS = {
  "openai/gpt-oss-120b": "GPT-OSS 120B (Reasoning)",
  "openai/gpt-oss-20b": "GPT-OSS 20B (Fast)",
};

const STAGES = [
  { id: "find", label: "Discover", cmd: "/find", Icon: Search, tone: "teal" },
  { id: "inspect", label: "Inspect", cmd: "/inspect", Icon: Layers, tone: "sky" },
  { id: "open", label: "Extract", cmd: "/open", Icon: FileText, tone: "indigo" },
  { id: "llm", label: "Reason", cmd: "LLM", Icon: Cpu, tone: "emerald" },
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
  if (k.startsWith("otk_")) return { id: "otari", name: "Otari", defaultModel: "alibaba/qwen3-235b-a22b-instruct-2507" };
  if (k.startsWith("gsk_")) return { id: "groq", name: "Groq", defaultModel: "openai/gpt-oss-120b" };
  if (k.startsWith("AIza")) return { id: "gemini", name: "Gemini", defaultModel: "gemini-2.5-flash" };
  if (k.startsWith("sk-or-")) return { id: "openrouter", name: "OpenRouter", defaultModel: "openai/gpt-4o-mini" };
  if (k.startsWith("xai-")) return { id: "xai", name: "xAI Grok", defaultModel: "grok-3-mini" };
  if (k.startsWith("sk-")) return { id: "openai", name: "OpenAI", defaultModel: "gpt-4o-mini" };
  return { id: "otari", name: "Custom", defaultModel: "" };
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
  const [model, setModel] = useState("alibaba/qwen3-235b-a22b-instruct-2507");
  const [customModel, setCustomModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [liveStage, setLiveStage] = useState("idle");
  const [liveText, setLiveText] = useState("Ready");
  const [liveSteps, setLiveSteps] = useState([]);
  const [result, setResult] = useState(null);
  const [expanded, setExpanded] = useState({});
  const [sessionRuns, setSessionRuns] = useState(readSessionRuns);

  const detectedByok = detectKeyLabel(customKey);
  const providerName = (status?.provider || "otari").toUpperCase();
  const serverModels = Array.isArray(status?.models) && status.models.length > 0
    ? Object.fromEntries(status.models.map((m) => [m.id, m.label || m.id]))
    : status?.models && !Array.isArray(status.models) && Object.keys(status.models).length > 0
      ? status.models
      : status?.provider === "groq"
        ? FALLBACK_GROQ_MODELS
        : FALLBACK_OTARI_MODELS;

  useEffect(() => {
    fetch("/agent/status")
      .then((r) => r.json())
      .then((info) => {
        setStatus(info);
        if (info?.model) setModel(info.model);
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
      setError(`Paste your LLM API key or switch back to Built-in ${providerName} Key.`);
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
                ? `Searching: "${(data.args?.query || "").slice(0, 32)}"`
                : data.stage === "inspect"
                  ? "Inspecting sections…"
                  : "Opening evidence…",
            );
          } else if (ev === "step") {
            setLiveSteps((prev) => [...prev, data]);
          } else if (ev === "done") {
            setResult(data);
            recordRun(payload, data);
            setLiveStage("done");
            setLiveText(`${data.elapsedMs} ms`);
          } else if (ev === "error") {
            throw new Error(data.message || "Agent stream error.");
          }
        }
      }
    } catch (err) {
      setError(err.message);
      setLiveStage("error");
      setLiveText("Request failed");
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
        <div className="agenttopbar card3d">
          <div className="row spread agenthead">
            <div className="agenttitle">
              <h1>Ask AI Agent</h1>
              <p className="agentdesc">
                Test any web or practice query through <code>/find</code> → <code>/inspect</code> → <code>/open</code>
              </p>
            </div>
            <div className="agentcontrolsrow">
              {status && (
                <span className={"agentpill " + (status.configured || customKey.trim() ? "ready" : "off")}>
                  <Sparkles size={13} />
                  {keyMode === "byok"
                    ? detectedByok
                      ? `BYOK · ${detectedByok.name}`
                      : "Enter BYOK"
                    : status.configured
                      ? `Server · ${providerName}`
                      : "Key missing"}
                </span>
              )}
              <div className="segmented compactseg" role="group" aria-label="LLM Key Mode">
                <button
                  type="button"
                  className={keyMode === "server" ? "active" : ""}
                  onClick={() => setKeyMode("server")}
                >
                  <KeyRound size={12} />
                  {providerName}
                </button>
                <button
                  type="button"
                  className={keyMode === "byok" ? "active" : ""}
                  onClick={() => setKeyMode("byok")}
                >
                  BYOK
                </button>
              </div>
            </div>
          </div>

          {keyMode === "byok" && (
            <div className="byokfields">
              <input
                type="password"
                aria-label="Bring your own LLM API key"
                autoComplete="new-password"
                placeholder="Paste Otari (otk_...), Groq (gsk_...), Gemini (AIza...), OpenAI (sk-...), or xAI key"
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
          )}
        </div>

        <form onSubmit={ask} className="composer3d card3d">
          <div className="modepicker compactpicker">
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
                list={serverModels}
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

          <div className="promptbox compactprompt">
            <div className="row spread prompttop">
              <span className="kicker">
                <Sparkles size={12} />
                Query or Practice Prompt
              </span>
              {question && (
                <button type="button" className="cleartext" onClick={() => setQuestion("")}>
                  <X size={12} />
                  Clear
                </button>
              )}
            </div>
            <textarea
              aria-label="Ask AI Agent question"
              rows={2}
              maxLength={2000}
              required
              placeholder="Paste any Hack the Flame prompt or web question (Ctrl+Enter to run)…"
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
                <span>Try:</span>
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
                className="primary askbtn"
                disabled={
                  busy || !question.trim() || ((mode === "page" || mode === "endpoint") && !url.trim())
                }
              >
                {busy ? "Running…" : "Ask Agent"}
                <CornerDownLeft size={14} />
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
                  {result.provider} · {result.model} · {result.keySource === "byok" ? "BYOK" : "Server"}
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
                    Reply Tokens & Cost Breakdown
                  </span>
                  <span className="savingchip">
                    <ArrowDown size={13} />
                    {metrics.savingsPercent}% saved
                  </span>
                </div>

                <div className="costbars">
                  <div className="barrow">
                    <span>Full Pages (Without ContextLens)</span>
                    <strong>{metrics.fullDocumentTokens.toLocaleString()} tok</strong>
                  </div>
                  <div className="trackbar">
                    <div className="fillraw" style={{ width: "100%" }} />
                  </div>
                  <div className="barrow">
                    <span>Opened / Total Reply Tokens</span>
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
                    <small>Reply Tokens</small>
                    <strong>{(metrics.replyTokens ?? metrics.openedTokens).toLocaleString()}</strong>
                  </div>
                  <div>
                    <small>LLM Total Tokens</small>
                    <strong>{(metrics.llmTokens?.total || 0).toLocaleString()}</strong>
                  </div>
                  <div>
                    <small>Actual Cost</small>
                    <strong>{fmtUsd(metrics.cost?.actualCostUsd)}</strong>
                  </div>
                  <div>
                    <small>Raw Cost</small>
                    <strong>{fmtUsd(metrics.cost?.rawCostUsd)}</strong>
                  </div>
                  <div>
                    <small>Saved</small>
                    <strong className="savedusd">{fmtUsd(metrics.cost?.costSavedUsd)}</strong>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="card3d sessioncard">
          <div className="row spread">
            <span className="kicker">
              <Gauge size={13} />
              Session Median ({sessionRuns.length} run{sessionRuns.length === 1 ? "" : "s"})
            </span>
            <div className="row">
              <span className={"savingchip " + (sessionMedianReply > 700 ? "warnchip" : "")}>
                Median: {sessionMedianReply.toLocaleString()} tok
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
              Run practice prompts to measure live per-query <code>replyTokens</code> and session median.
            </p>
          ) : (
            <div className="runhistorylist">
              {sessionRuns.slice(0, 8).map((r) => (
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
        <div className={"trainstage3d " + (busy ? "isrunning" : liveStage === "done" ? "isdone" : "")}>
          <div className="row spread trainhead">
            <span className="kicker">
              <TrainFront size={14} />
              Live Retrieval Train
            </span>
            <span
              className={
                "livebadge " +
                (busy ? "pulse" : liveStage === "done" ? "done" : liveStage === "error" ? "err" : "")
              }
              title={liveText}
            >
              <ArrowRight size={12} />
              <span>{liveText}</span>
            </span>
          </div>

          <div className="railwrap">
            <div className="railtrack">
              <div className={"railfill " + (busy ? "animated" : "")} style={{ width: `${trainPercent}%` }} />
              {busy && (
                <div className="trainshuttle" style={{ left: `${Math.max(4, trainPercent - 7)}%` }}>
                  <TrainFront size={14} />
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
                        `station tone-${st.tone} ` + (isActive ? "active" : isDone ? "done" : "")
                      }
                    >
                      <span className="stationdot">
                        {isDone && !isActive ? <CheckCircle2 size={14} /> : <Icon size={14} />}
                      </span>
                      <strong>{st.label}</strong>
                      <small>{st.cmd}</small>
                    </div>
                    {idx < STAGES.length - 1 && (
                      <ArrowRight className={"arrowhop " + (isActive ? "moving" : "")} size={14} />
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
                Run a prompt on the left to watch <code>/find</code> → <code>/inspect</code> → <code>/open</code> glide in live.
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
