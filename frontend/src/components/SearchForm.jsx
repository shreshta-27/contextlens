import {Search,Globe,Monitor,LockKeyhole,Database,CalendarDays,UserRound,X,CornerDownLeft} from "lucide-react"
import {Select} from "./UI.jsx"; import {initial,emptyAccess} from "../services/preferences.js"
export default function SearchForm({form,setForm,input,run,busy,changeAccess,privateMode,access}){return (<>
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
                  web: "Web search",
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
              {form.mode === "web" ? (
                <span className="webhint">Search across public sites</span>
              ) : form.mode ? (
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
                <>
                  <button
                    className="webswitch"
                    type="button"
                    onClick={() =>
                      setForm({ ...initial, mode: "web", query: "", role: "" })
                    }
                  >
                    <Search />
                    Web search
                  </button>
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
                </>
              )}
            </div>
            {form.mode === "web" ? (
              <div className="webhint">
                Queries may be sent to Brave Search, Bing and Wikipedia. Use
                public information only.
              </div>
            ) : (
              form.mode && (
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
              )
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
                  {form.mode !== "web" && (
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
                  )}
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
                  Boolean(form.mode && form.mode !== "web" && !form.url.trim())
                }
              >
                {busy ? "Searching…" : "Search"}
                <CornerDownLeft />
              </button>
            </div>
          </form>

</>)}
