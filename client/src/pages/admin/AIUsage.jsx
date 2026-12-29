import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Download, RefreshCw, RotateCcw, ArrowUpDown } from "lucide-react";
import { Bar, Line, ComposedChart, ResponsiveContainer, CartesianGrid, XAxis, YAxis, Tooltip } from "recharts";
import useAdminCsv from "./useAdminCsv.js";
import api from "../../services/api.js";
import "./aiUsage.css";

const base = "/admin/ai-analytics";
const defaults = { range: "30", purpose: "", status: "", model: "", audience: "" };
const purposes = { chat: "Conversation", edit: "Edit", regenerate: "Regeneration", insights: "Insights" };
const features = { instructions: "Instructions", knowledge: "Document RAG", memory: "Project memory" };
const errors = { provider_rate_limit: "Provider rate limit", local_rate_limit: "Local rate limit",
  provider_unavailable: "Provider unavailable", request_timeout: "Timeout", invalid_response: "Invalid response",
  network_failure: "Network failure", user_cancellation: "Cancellation", internal_failure: "Internal failure", unknown: "Unknown" };
const audience = { guest: "Guest", authenticated: "Authenticated" };
const statuses = { successful: "Successful", failed: "Failed only", timed_out: "Timed out",
  rate_limited: "Rate limited", cancelled: "Cancelled" };
const primary = { requests: "AI requests", successful: "Successful", failed: "Failed incl. limits", cancelled: "Cancelled" };
const tokenLabels = { inputTokens: "Input tokens", outputTokens: "Output tokens", totalTokens: "Total tokens" };
const latency = { averageMs: "Mean duration", medianMs: "Median", p95Ms: "P95", firstTextMs: "First text" };
const labels = { ...primary, successRate: "Success rate", users: "Registered senders", ...tokenLabels, ...latency,
  beforeProvider: "Before provider", timedOut: "Timed out", rateLimited: "Rate limited", ...audience, ...purposes, ...features, ...errors };
const modelColumns = { model: "Model", requests: "Requests", successful: "Successes", failed: "Failed",
  successRate: "Success rate", averageMs: "Mean", p95Ms: "P95", durationSamples: "Timed",
  inputTokens: "Input", outputTokens: "Output", totalTokens: "Total", totalTokensCoverage: "Coverage" };
const fmt = (n, key = "") => n == null ? "—" : n.toLocaleString() +
  (key.endsWith("Ms") ? " ms" : key === "successRate" || key.endsWith("Coverage") ? "%" : "");
const seriesColors = ["var(--brand)", "var(--accent-secondary)", "var(--text-muted)"];
const rowsFor = (obj, counts) => Object.entries(obj).map(([name, label]) => ({ label, value: counts[name] }));
const compact = n => n.toLocaleString("en", { notation: "compact" });

function Plot({ title, rows, series, line = false, horizontal = false }) {
  const Series = line ? Line : Bar;
  const fields = Object.entries(series);
  const names = rows.map(row => row.label);
  const noSamples = !rows.some(row => fields.some(([key]) => row[key] != null && (!horizontal || row[key] > 0)));
  return <figure aria-label={title}>
    <figcaption>{title}</figcaption>
    {!horizontal && <div className="analytics-legend">{fields.map(([key, name], i) =>
      <span key={key} style={{ "--series": seriesColors[i] }}>{name}</span>)}</div>}
    <div className="analytics-plot" style={horizontal ? { height: Math.max(182, rows.length * 29 + 30) } : undefined}>
      {noSamples ? <p>No recorded samples</p> :
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <ComposedChart data={rows} layout={horizontal ? "vertical" : "horizontal"} accessibilityLayer
            margin={{ top: 8, right: 14, bottom: 2 }}>
            <CartesianGrid horizontal={!horizontal} vertical={horizontal} stroke="var(--line)" />
            <XAxis axisLine={false} tickLine={false} stroke="var(--text-muted)" minTickGap={18}
              {...(horizontal ? { type: "number", tickFormatter: compact, allowDecimals: false } :
                { dataKey: "date", tickFormatter: s => s.slice(5) })} />
            <YAxis axisLine={false} tickLine={false} stroke="var(--text-muted)"
              {...(horizontal ? { type: "category", dataKey: "label", interval: 0, width: 126,
                tickFormatter: s => s.length > 20 ? s.slice(0, 18) + "…" : s } :
                { width: 44, allowDecimals: false, tickFormatter: compact, domain: [0, max => Math.max(1, max)] })} />
            <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--line)", fill: "var(--surface-soft)" }}
              contentStyle={{ background: "var(--floating)", borderColor: "var(--line)", borderRadius: 8, maxWidth: 220, overflowWrap: "anywhere" }}
              itemStyle={{ color: "var(--text)" }} />
            {fields.map(([key, name], index) => <Series key={key} dataKey={key} name={name}
              stroke={seriesColors[index]} fill={seriesColors[index]} isAnimationActive={false}
              {...(line ? { dot: rows.length < 15, strokeWidth: 2 } : { stackId: "counts", maxBarSize: 22 })} />)}
          </ComposedChart>
        </ResponsiveContainer>}
    </div>
    {horizontal && <details><summary>View counts</summary>{rows.map(({ value }, i) =>
      <p key={names[i]}>{names[i]} · {fmt(value)}</p>)}</details>}
  </figure>;
}

function Models({ rows }) {
  const [sort, setSort] = useState({ key: "requests", direction: -1 });
  const [page, setPage] = useState(0);
  const sorted = [...rows].sort((a, b) => {
    const x = a[sort.key], y = b[sort.key];
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return sort.direction * (typeof x === "string" ? x.localeCompare(y) : x - y);
  });
  return <>
    <h2>Model performance</h2>
    <p>Coverage is the share of requests reporting total tokens. Timed counts measured durations.</p>
    {rows.length ? <div className="analytics-table" tabIndex={0} role="region" aria-label="Model comparison">
      <table><thead><tr>{Object.entries(modelColumns).map(([key, name]) =>
        <th key={key} aria-sort={sort.key !== key ? "none" : sort.direction === 1 ? "ascending" : "descending"}>
          <button onClick={() => { setPage(0); setSort({ key, direction: key === sort.key ? -sort.direction : 1 }); }}>
            {name} <ArrowUpDown size={12} /></button>
        </th>)}</tr></thead>
        <tbody>{sorted.slice(page * 10, page * 10 + 10).map(row => <tr key={row.model}>
          {Object.keys(modelColumns).map(k => <td key={k}>{fmt(row[k], k)}</td>)}</tr>)}</tbody>
      </table>
      {rows.length > 10 && <div className="admin-heading">
        <button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
        Page {page + 1} of {Math.ceil(rows.length / 10)}
        <button disabled={(page + 1) * 10 >= rows.length} onClick={() => setPage(page + 1)}>Next</button>
      </div>}
    </div> : <p>No requests with a recorded model.</p>}
  </>;
}

function Report({ report }) {
  const { current, previous, daily, models, period, changes } = report;
  const range = window => window.start + " – " + window.end;
  const dailyKeys = ["requests", "successful", "failed", "cancelled", ...Object.keys(tokenLabels),
    "averageMs", "firstTextMs", ...Object.keys(errors)];
  const distribution = (title, rows) => <Plot title={title} rows={rows} horizontal series={{ value: "Requests" }} />;
  const group = (items, style) => <dl className={style}>{Object.entries(items).map(([key, label]) => {
    const token = key in tokenLabels;
    const samples = key === "firstTextMs" ? current.firstTextSamples : current.durationSamples;
    return <div key={key}><dt>{label}</dt><dd>{fmt(current[key], key)}</dd>
      {token && <small>{fmt(current[key + "Coverage"], "Coverage")} · {current[key + "Samples"]} reports</small>}
      {key in latency && <small>{fmt(samples)} samples</small>}
      {changes[key] != null && <small>{changes[key] > 0 ? "+" : ""}{changes[key]}% vs prior</small>}
    </div>;
  })}</dl>;
  return <>
    <p>{range(period.current)} UTC · Prior {range(period.previous)}
      {period.partial && " · Both final days through " + period.current.endExclusive.slice(11, 19) + " UTC"}</p>
    <p>Retention {report.retentionDays} days · {report.firstRecordedAt ?
      "Earliest retained event " + report.firstRecordedAt.slice(0, 10) : "Recording history unavailable"}
      {!report.comparable && " · Insufficient history for comparisons"}</p>
    {!current.requests && <p role="status">No recorded AI requests match this period and filters.</p>}
    {group(primary, "admin-cards")}
    {group({ successRate: labels.successRate, users: labels.users, ...tokenLabels }, "usage-strip")}
    {group(latency, "usage-strip")}
    <p>Success rate uses all recorded requests. Failures include {current.timedOut} timeouts and {current.rateLimited} rate limits.
      {" "}{current.beforeProvider} requests stopped before provider execution. Durations include all measured outcomes.
      First text uses measured streams. Median and P95 are approximate. A dash means unavailable.</p>
    <div className="analytics-grid">
      <Plot title="Daily requests" rows={daily} series={{ requests: "Requests" }} line />
      <Plot title="Daily outcomes" rows={daily} series={{ successful: "Successful", failed: "Failed", cancelled: "Cancelled" }} />
      <Plot title="Reported tokens" rows={daily} series={{ inputTokens: "Input", outputTokens: "Output" }} />
      <Plot title="Mean latency" rows={daily} series={{ averageMs: "Generation (ms)", firstTextMs: "First text (ms)" }} line />
      {distribution("Model usage · top 8", models.slice(0, 8).map(row => ({ label: row.model, value: row.requests })))}
      {distribution("Request audience", rowsFor(audience, current))}
      {distribution("Generation purpose", rowsFor(purposes, current))}
      {distribution("Context features · may overlap", rowsFor(features, current))}
      {distribution("Errors and cancellations", rowsFor(errors, current).filter(row => row.value))}
      <Plot title="Daily interruptions" rows={daily} series={{ timedOut: "Timeout", rateLimited: "Rate limit", cancelled: "Cancelled" }} line />
    </div>
    <Models key={report.generatedAt} rows={models} />
    <details><summary>Daily values and error trends</summary>
      <div className="analytics-table" tabIndex={0} role="region" aria-label="Daily AI usage">
        <table><thead><tr><th>UTC date</th>{dailyKeys.map(k => <th key={k}>{labels[k]}</th>)}</tr></thead>
          <tbody>{daily.map(row => <tr key={row.date}><th>{row.date}</th>
            {dailyKeys.map(k => <td key={k}>{fmt(row[k], k)}</td>)}</tr>)}</tbody></table>
      </div>
    </details>
    <details><summary>Period comparison</summary>
      <div className="analytics-table" tabIndex={0} role="region" aria-label="AI usage comparison">
        <table><thead><tr><th>Metric</th><th>Selected</th><th>Prior</th><th>Change</th></tr></thead>
          <tbody>{Object.entries(labels).map(([k, label]) => <tr key={k}><th>{label}</th><td>{fmt(current[k], k)}</td>
            <td>{report.comparable ? fmt(previous[k], k) : "—"}</td><td>{fmt(changes[k], "Coverage")}</td></tr>)}</tbody></table>
      </div>
    </details>
  </>;
}

export default function AIUsage() {
  const authorize = useOutletContext();
  const [draft, setDraft] = useState(defaults);
  const [params, setParams] = useState({ range: "30" });
  const [report, setReport] = useState(null);
  const [models, setModels] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const csv = useAdminCsv();
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.get(base, { params, signal }).then(({ data: { data } }) => {
      if (signal.aborted) return;
      setModels(old => [...new Set([...old, ...data.models.map(m => m.model)])].sort());
      setReport(data);
    }).catch(err => {
      if (signal.aborted) return;
      if ([401, 403].includes(err.response?.status)) authorize(err.response.status);
      else if (err.response?.status === 422) setError("Too many models. Narrow the reporting period.");
      else setError(err.response?.status === 400 ? "Check the filters and date range." : "Could not load AI usage. Refresh to retry.");
    }).finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [params, authorize]);

  const query = Object.fromEntries(Object.entries(draft).filter(([key, value]) =>
    value && (draft.range === "custom" || !["start", "end"].includes(key))));
  const dirty = JSON.stringify(params) !== JSON.stringify(query);
  const invalid = draft.range === "custom" && (!draft.start || !draft.end || draft.start > draft.end ||
    draft.end > today || Date.parse(draft.end) - Date.parse(draft.start) >= 90 * 86400000);
  function load(next) {
    setLoading(true);
    setError("");
    setReport(null);
    setParams(next);
  }
  const input = key => ({ value: draft[key] || "", onChange: event => setDraft({ ...draft, [key]: event.target.value }) });
  const select = (key, label, choices) => <select aria-label={label} {...input(key)}>
    {key !== "range" && <option value="">{label}</option>}
    {Object.entries(choices).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
  </select>;
  const download = () => csv.download(base, params, "nexora-ai-usage.csv");
  return <section className="ai-usage" aria-busy={loading}>
    {csv.error && <p role="alert">{csv.error}</p>}
    <div className="admin-heading">
      <form onSubmit={e => { e.preventDefault(); if (!invalid) load(query); }}>
        {select("range", "Reporting period", { 7: "Last 7 days", 30: "Last 30 days", 90: "Last 90 days", custom: "Custom dates" })}
        {draft.range === "custom" && <>
          <input type="date" max={today} aria-label="Start UTC" {...input("start")} />
          <input type="date" max={today} aria-label="End UTC" {...input("end")} />
        </>}
        {select("model", "All models", Object.fromEntries(models.map(m => [m, m])))}
        {select("purpose", "All purposes", purposes)}
        {select("status", "All statuses", statuses)}
        {select("audience", "All audiences", audience)}
        <button disabled={loading || invalid}><RefreshCw size={14} />{dirty ? "Apply" : "Refresh"}</button>
        <button type="button" onClick={() => { setDraft(defaults); load({ range: "30" }); }}><RotateCcw size={14} />Reset</button>
        <button type="button" disabled={csv.saving || dirty || !report} onClick={download}><Download size={14} />{csv.saving ? "Exporting..." : "Export CSV"}</button>
      </form>
    </div>
    {invalid && <p role="alert">Choose 1–90 UTC days through today.</p>}
    {error && <p role="alert">{error}</p>}
    {loading && <div className="admin-cards" role="status" aria-label="Loading AI usage">
      {[1,2,3,4].map(n => <div key={n}><span className="admin-skeleton" /></div>)}</div>}
    {report && <>
      <p role="status">{dirty && "Unapplied filters · "}Last refreshed {report.generatedAt.slice(0, 19).replace("T", " ")} UTC</p>
      <Report report={report} />
    </>}
  </section>;
}
