import {Search,ChevronRight} from "lucide-react"
import {Mark,CopyButton} from "../components/UI.jsx";import {initial} from "../services/preferences.js"
export default function TestingPage({launch}){return (<>
<h1>Testing guide</h1>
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
</>)}
