import { strict as assert } from "node:assert";
import test from "node:test";
import { selectDashboardProject } from "../src/dashboardSelection.mjs";

test("Dashboard chooses the project with the newest completed analysis timestamp", () => {
  const selected = selectDashboardProject([
    { id: "created-last", date: 500, analysisId: undefined },
    { id: "analysis-old", date: 100, analysisId: "a1" },
    { id: "analysis-new", date: 300, analysisId: "a2" },
  ]);

  assert.equal(selected.id, "analysis-new");
});

test("Dashboard falls back to the newest project when no analysis exists", () => {
  const selected = selectDashboardProject([
    { id: "older", date: 10 },
    { id: "newer", date: 20 },
  ]);

  assert.equal(selected.id, "newer");
  assert.equal(selectDashboardProject([]), undefined);
});
