import {Search,ExternalLink} from "lucide-react"
import {Mark,CopyButton} from "../components/UI.jsx";import {initial} from "../services/preferences.js"
export default function SourcesPage({docs}){return (<>
<h1>Sources</h1>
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
</>)}
