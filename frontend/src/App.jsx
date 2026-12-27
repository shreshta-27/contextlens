import {Search,History,Library,PanelLeft,ChevronRight,ChevronDown,BookOpen,Database,Terminal,Sparkles} from "lucide-react"
import {Routes,Route,Navigate,useNavigate,useLocation} from "react-router-dom";import {usePlayground} from "./hooks/usePlayground.js";import {routes} from "./routes.js";import Playground from "./pages/Playground.jsx";
import AgentPage from "./pages/AgentPage.jsx";
import SourcesPage from "./pages/SourcesPage.jsx";
import HistoryPage from "./pages/HistoryPage.jsx";
import ApiPage from "./pages/ApiPage.jsx";
import TestingPage from "./pages/TestingPage.jsx";
export default function App(){const navigate=useNavigate();const {pathname}=useLocation();const workspace=usePlayground(navigate);const {side,setSide,show,docs,online,data,endpoint}=workspace;const panel=Object.keys(routes).find(k=>routes[k]===pathname)||"Playground";  const meta = (url) =>
    docs.find((d) => d.url === url) ||
    (url ? { site: new URL(url).hostname, id: "web", type: "web" } : {});
  const active = meta(data?.selected?.url);
  const body = data?.trace[endpoint];
return (    <div className={side ? "app expanded" : "app"}>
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
                ["Ask AI Agent", Sparkles],
                ["Sources", Library],
                ["History", History],
                ["Developer"],
                ["API explorer", Terminal],
                ["Testing guide", BookOpen],
              ].map(([title, Icon]) =>
                Icon ? (
                  <button
                    key={title}
                    className={title === panel ? "current" : ""}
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
          Workspace <ChevronRight /> <strong>{panel}</strong>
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
<main><Routes><Route path="/" element={<Playground workspace={{...workspace,meta,active}}/>}/><Route path={routes["Ask AI Agent"]} element={<AgentPage/>}/><Route path={routes["Sources"]} element={<SourcesPage {...workspace} body={body}/>}/><Route path={routes["History"]} element={<HistoryPage {...workspace} body={body}/>}/><Route path={routes["API explorer"]} element={<ApiPage {...workspace} body={body}/>}/><Route path={routes["Testing guide"]} element={<TestingPage {...workspace} body={body}/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes>{panel!=="Playground"&&<button aria-label="Close" onClick={()=>show("")}>Back to playground</button>}</main></div></div>)}
