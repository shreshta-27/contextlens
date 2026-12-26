import {ChevronRight,Copy,FileText,Table2,ExternalLink,ArrowDown} from "lucide-react"
import {CopyButton} from "./UI.jsx"
export default function Evidence({ data }) {
  const { opened, selected, slice, full } = data;
  const [header, ...rows] = opened.content
    .split("\n")
    .map((row) => row.split(" | "));
  const saving = full > 0 ? Math.floor(1000 * (1 - slice.tokens / full)) / 10 : 0;
  return (
    <>
      <div className="row spread">
        <span className="kicker">
          {slice.kind === "table" ? <Table2 /> : <FileText />}
          {slice.kind} · {slice.tokens} tokens
        </span>
        <CopyButton text={opened.content} />
      </div>
      <h3>{slice.title}</h3>
      {opened.kind === "table" ? (
        <div className="tablebox">
          <table>
            <thead>
              <tr>
                {header.map((h, index) => (
                  <th key={index}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <blockquote>{opened.content}</blockquote>
      )}
      <div className="savings">
        <span>
          <ArrowDown />
          {saving}% fewer tokens
        </span>
        <span>
          {full} full text <ChevronRight />
          {slice.tokens} returned
        </span>
      </div>
      <div className="row spread citation">
        <a href={selected.url} target="_blank" rel="noreferrer">
          View original <ExternalLink />
        </a>
        <CopyButton
          label="Copy citation"
          text={
            selected.title +
            " — " +
            slice.title +
            " (" +
            (selected.date || "undated") +
            ") " +
            selected.url +
            "\n" +
            opened.content
          }
        />
      </div>
    </>
  );
}
