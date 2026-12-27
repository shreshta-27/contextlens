import assert from "node:assert/strict";
import test from "node:test";
import { extractDocument } from "../modules/core/extract.js";

test("an oversized second lead paragraph stays searchable after a short infobox", () => {
  const detail = "The launch window was selected following orbital measurements. ".repeat(22);
  const doc = extractDocument({
    id: "https://en.wikipedia.org/wiki/Example_Observatory",
    title: "Example Observatory",
    html: '<table class="infobox"><tr><th>Founder</th><td>Academy</td></tr></table>' +
      "<p>Example Observatory studies stars.</p><p>" + detail + "Liftoff occurred in 2003.</p>",
  });
  assert.ok(doc.slices.some(s => s.content.includes("Founder") && s.content.includes("Academy")));
  assert.ok(doc.slices.some(s => s.content.includes("Liftoff occurred in 2003.")));
  assert.ok(doc.slices.every(s => s.tokens < 300));
});
