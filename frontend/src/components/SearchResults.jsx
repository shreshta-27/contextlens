import {Search,Monitor,LockKeyhole,ChevronRight,ArrowUpRight,Braces,Clock3,ShieldCheck,Check,FileText,Table2,Layers,TriangleAlert,RefreshCw} from "lucide-react"
import {Mark} from "./UI.jsx";import Evidence from "./Evidence.jsx";import {formatDate,initial} from "../services/preferences.js"
export default function SearchResults({data,error,run,form,busy,meta,active,tab,setTab,launch}){return (<>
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

</>)}
