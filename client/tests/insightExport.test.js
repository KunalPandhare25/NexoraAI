import test from "node:test";
import assert from "node:assert/strict";
import { exportInsights } from "../src/services/insightExport.js";

for (const format of ["md", "txt", "json"]) {
  test("insight export includes progress and excludes private metadata in " + format, () => {
    const result = exportInsights({
      summary: "Launch. Bearer private-token", keyTopics: ["Design"], keyDecisions: [{ text: "Turquoise" }],
      unresolvedQuestions: ["Where?"], importantInformation: [{ text: "api_key=private" }],
      model: "internal", systemInstruction: "hidden", sourceSnapshotHash: "hash",
      actionItems: [{ id: "internal", title: "Prepare slides", description: "Draft deck", status: "completed",
        priority: "high", sourceMessageIds: ["private"] }],
    }, format);
    for (const text of ["Launch", "Design", "Turquoise", "Where", "Prepare slides", "completed"]) assert.ok(result.includes(text));
    assert.doesNotMatch(result, /internal|private|hidden|hash|sourceMessageIds/);
    if (format === "json") assert.equal(JSON.parse(result).actionItems[0].priority, "high");
  });
}
