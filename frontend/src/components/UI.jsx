import {ChevronDown,CodeXml,BookOpen,ShieldCheck,Copy,Check,FileText,CreditCard,Archive} from "lucide-react"
import {useState} from "react"
const names = {
  limits: BookOpen,
  security: ShieldCheck,
  retries: CodeXml,
  pricing: CreditCard,
  archive: Archive,
};
export function Mark({ id }) {
  const Icon = names[id] || FileText;
  return (
    <span className={"mark " + id}>
      <Icon size={17} />
    </span>
  );
}
export function Select({ icon: Icon, label, value, list, change }) {
  return (
    <label className="select">
      <Icon size={15} />
      {list[value]}
      <ChevronDown size={14} />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        {Object.entries(list).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
export function CopyButton({ text, label = "Copy" }) {
  const [status, set] = useState("");
  return (
    <button
      className="copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          set("Copied");
        } catch {
          set("Copy failed");
        }
        setTimeout(() => set(""), 1800);
      }}
    >
      {status === "Copied" ? <Check /> : <Copy />}
      {status || label}
    </button>
  );
}
