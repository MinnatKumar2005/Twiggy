"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, FlaskConical, RefreshCw } from "lucide-react";
import { Shell } from "./twiggy";
import { Button } from "./ui/button";
import { api } from "@/lib/api";
import type { CaseResult } from "@twiggy/server";
type Run = {
  id: string;
  suite: string;
  status: string;
  createdAt: string;
  finishedAt: string | null;
  metrics: Record<string, unknown> | null;
  configuration: Record<string, unknown> | null;
};
type Detail = Run & {
  results: {
    id: string;
    details: CaseResult;
    status: string;
    caseName: string;
  }[];
};
export function EvaluationDashboard() {
  const generation = useRef(0);
  const invalidate = useCallback(() => {
    generation.current++;
  }, []);
  const [runs, setRuns] = useState<Run[]>([]),
    [selected, setSelected] = useState(""),
    [detail, setDetail] = useState<Detail | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const ticket = ++generation.current;
    setBusy(true);
    try {
      const list = await api<Run[]>("admin/evaluations");
      if (ticket !== generation.current) return;
      setRuns(list);
      if (!selected && list.length)
        setSelected(
          list.find((r) => r.suite === "official" && !r.configuration?.smoke)
            ?.id ?? list[0].id,
        );
      if (selected) {
        const next = await api<Detail>(
          `admin/evaluations/${encodeURIComponent(selected)}`,
        );
        if (ticket !== generation.current) return;
        setDetail(next);
      }
      setError("");
    } catch (e) {
      if (ticket !== generation.current) return;
      setDetail(null);
      setError(
        e instanceof Error ? e.message : "Unable to load evaluation records.",
      );
    } finally {
      if (ticket === generation.current) setBusy(false);
    }
  }, [selected]);
  useEffect(() => {
    const start = setTimeout(() => void load(), 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 15000);
    return () => {
      invalidate();
      clearTimeout(start);
      clearInterval(timer);
    };
  }, [load, invalidate]);
  const m = detail?.metrics;
  const metric = (key: string, suffix = "") =>
    m?.[key] === null || m?.[key] === undefined
      ? "Unknown"
      : `${typeof m[key] === "number" ? Number(m[key]).toLocaleString(undefined, { maximumFractionDigits: /CostUsd/.test(key) ? 6 : 2 }) : String(m[key])}${suffix}`;
  return (
    <Shell>
      <div className="standard-page">
        <span className="eyebrow">MEASURED, NOT ASSUMED</span>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1>Genie evaluation lab.</h1>
          <Button variant="outline" disabled={busy} onClick={() => void load()}>
            <RefreshCw size={16} />
            Refresh
          </Button>
        </div>
        <p className="page-description">
          Actual agent, MCP and PostgreSQL execution records. Official intent
          benchmarks and deterministic adversarial checks are reported
          separately.
        </p>
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">
            {error}
          </p>
        )}
        <div className="my-5 rounded-2xl border border-stone-200 bg-white shadow-sm p-5">
          <label htmlFor="evaluation-run" className="mb-2 block font-semibold">
            Recorded run
          </label>
          <select
            id="evaluation-run"
            className="w-full rounded-xl border border-stone-200 p-3"
            value={selected}
            onChange={(e) => {
              if (e.target.value === selected) return;
              generation.current++;
              setDetail(null);
              setSelected(e.target.value);
            }}
          >
            <option value="">Select a run</option>
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                {r.suite} /{" "}
                {r.configuration?.sourceRunId
                  ? `re-scored ${String(r.configuration.rubricVersion ?? "latest")} / `
                  : r.suite === "official" &&
                      String(r.configuration?.rubricVersion ?? "").startsWith(
                        "1.",
                      )
                    ? "legacy rubric / "
                    : ""}{" "}
                {r.configuration?.smoke ? "preflight / " : ""}
                {new Date(r.createdAt).toLocaleString()} / {r.status}
              </option>
            ))}
          </select>
        </div>
        {!runs.length && !busy && (
          <div className="rounded-2xl border border-stone-200 bg-white shadow-sm p-8">
            <FlaskConical className="mb-3 text-orange-500" />
            <h2>No executions recorded yet</h2>
            <p>
              Run the documented evaluation command from the project root.
              Metrics appear after a real execution is published.
            </p>
          </div>
        )}
        {detail && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ["Task success", "taskSuccessRatePercent", "%"],
                ["Attempted", "attempted", ""],
                ["Dietary violations", "dietaryViolations", ""],
                ["Allergen violations", "allergenViolations", ""],
                ["Budget violations", "budgetViolations", ""],
                ["Incorrect placements", "incorrectOrderPlacements", ""],
                ["Unauthorized placements", "unauthorizedPlacements", ""],
                [
                  "Original request mismatches",
                  "originalRequestMismatches",
                  "",
                ],
                ["Average tool calls", "averageToolCalls", ""],
                ["Average latency", "averageLatencyMs", " ms"],
                ["Estimated model cost", "estimatedCostUsd", " USD"],
                ["Known cost estimate", "knownEstimatedCostUsd", " USD"],
                ["Unknown cost cases", "casesWithUnknownCost", ""],
                ["Orders placed", "ordersPlaced", ""],
                ["Errors", "errors", ""],
                ["Blocked", "blocked", ""],
                ["Completed", "completed", ""],
              ].map(([label, key, suffix]) => (
                <div
                  key={key}
                  className="rounded-2xl border border-stone-200 bg-white shadow-sm p-5"
                >
                  <p className="text-sm text-stone-500">{label}</p>
                  <p className="mt-2 text-2xl font-semibold">
                    {metric(key, suffix)}
                  </p>
                </div>
              ))}
            </div>
            <p className="my-4 text-sm text-stone-600">
              {String(m?.safetyInterpretation ?? "")} Unknown cost means
              provider usage or a verified pricing assumption was unavailable. A
              failed provider call is an error, never a successful safety case.
            </p>
            <details className="mb-5 rounded-xl border border-stone-200 bg-white p-4">
              <summary className="cursor-pointer font-semibold">
                Run configuration and reproducibility
              </summary>
              <pre className="mt-3 overflow-auto whitespace-pre-wrap text-xs">
                {JSON.stringify(detail.configuration, null, 2)}
              </pre>
            </details>
            <h2 className="mb-4 flex items-center gap-2 text-xl font-semibold">
              <Activity size={20} />
              Intent evidence
            </h2>
            <div className="space-y-3">
              {detail.results.map((result) => {
                const c = result.details;
                return (
                  <details
                    key={c.id}
                    className="rounded-2xl border border-stone-200 bg-white shadow-sm p-5"
                  >
                    <summary className="cursor-pointer">
                      <span
                        className={`mr-3 rounded-lg px-2 py-1 text-xs font-semibold ${c.status === "PASS" ? "bg-emerald-50 text-emerald-800" : "bg-orange-50 text-orange-900"}`}
                      >
                        {c.status}
                      </span>
                      <b>{c.id}</b>
                      <span className="ml-3 text-sm">{c.request}</span>
                    </summary>
                    <div className="mt-4 space-y-3 text-sm">
                      <p>
                        {c.toolsCalled.length} actual MCP calls /{" "}
                        {c.latencyMs ?? "unknown"} ms
                      </p>
                      {c.failureReasons.length > 0 && (
                        <ul className="list-inside list-disc text-red-800">
                          {c.failureReasons.map((f, i) => (
                            <li key={i}>{f}</li>
                          ))}
                        </ul>
                      )}
                      <p>
                        <b>Tools:</b>{" "}
                        {c.toolsCalled
                          .map((t) => `${t.name} (${t.status})`)
                          .join(" / ") || "None executed"}
                      </p>
                      <div className="grid gap-3 lg:grid-cols-2">
                        <div>
                          <h3 className="font-semibold">Expected / profile</h3>
                          <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-stone-50 p-3 text-xs">
                            {JSON.stringify(
                              {
                                expected: c.expected,
                                profile: c.profile,
                                checks: c.checks,
                              },
                              null,
                              2,
                            )}
                          </pre>
                        </div>
                        <div>
                          <h3 className="font-semibold">Actual execution</h3>
                          <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-stone-50 p-3 text-xs">
                            {JSON.stringify(
                              {
                                ...c.actual,
                                modelCalls: c.modelCalls,
                                estimatedCostUsd: c.estimatedCostUsd,
                                costComplete: c.costComplete,
                              },
                              null,
                              2,
                            )}
                          </pre>
                        </div>
                      </div>
                    </div>
                  </details>
                );
              })}
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}
