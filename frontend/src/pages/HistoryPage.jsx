import {History,ChevronRight} from "lucide-react"
import {Mark,CopyButton} from "../components/UI.jsx";import {initial} from "../services/preferences.js"
export default function HistoryPage({history,setHistory,launch}){return (<>
<h1>History</h1>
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
</>)}
