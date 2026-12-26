import {Check} from "lucide-react"
import {useEffect,useRef,useState} from "react"; import {routes} from "../routes.js"; import {initial,emptyAccess,readHistory} from "../services/preferences.js"; import {requestEvidence} from "../services/api.js"
export function usePlayground(navigate) {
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
    [history, setHistory] = useState(readHistory);
  const [side, setSide] = useState(window.innerWidth >= 950),
    [endpoint, setEndpoint] = useState("find");
  const input = useRef(),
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
      if ((e.ctrlKey || e.metaKey) && e.key === "k" && input.current) {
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
    navigate(routes[name || 'Playground']);
    if(!name) input.current?.focus();
  }
  async function run(settings, source, slice) {
    const restricted = settings.mode && privateMode;
    const { type, ...credentials } = access;
    const ticket = ++current.current;
    const trace = source ? { ...data.trace } : {};
    const start = performance.now();
    setError("");
    setBusy(true);
    const request=(path,params)=>requestEvidence(path,params,{settings,restricted,credentials,trace});
    try {
      if (!source) {
        const catalog = await fetch("/sources").then((r) => r.json());
        if (ticket !== current.current) return;
        setDocs(catalog);
        await request("find", {
          query: settings.query.trim(),
          ...(settings.mode === "web"
            ? {}
            : settings.mode
              ? {
                  source:
                    settings.mode === "endpoint"
                      ? { search_url: settings.url.trim() }
                      : {
                          page_url: settings.url.trim(),
                          follow_links: settings.mode === "site",
                        },
                }
              : { collection: "atlas" }),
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
          if(!slice)throw Error(inspection.result.warnings[0]?.detail||"This source has no readable sections.")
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
return {access,changeAccess,privateMode,form,setForm,docs,data,online,error,busy,tab,setTab,history,setHistory,side,setSide,endpoint,setEndpoint,input,show,run,launch};
}
