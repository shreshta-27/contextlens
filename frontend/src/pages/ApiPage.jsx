import {Copy} from "lucide-react"
import {Mark,CopyButton} from "../components/UI.jsx";import {initial} from "../services/preferences.js"
export default function ApiPage({data,endpoint,setEndpoint,body}){return (<>
<h1>API explorer</h1>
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
</>)}
