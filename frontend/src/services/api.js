import {X} from "lucide-react"

    export async function requestEvidence(path, params, {settings,restricted,credentials,trace}) {
      const body = {
        contract: "agent-search/1",
        ...params,
        ...(settings.mode && settings.render
          ? { render: settings.render }
          : {}),
      };
      const response = await fetch("/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          restricted ? { ...body, account: credentials } : body,
        ),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error?.message || "API unavailable");
      trace[path] = {
        request: restricted ? { ...body, account: "[redacted]" } : body,
        response: result,
      };
      return {
        result,
        full: Number(response.headers.get("X-Document-Tokens")),
        method: response.headers.get("X-Retrieval-Mode"),
      };
    }
