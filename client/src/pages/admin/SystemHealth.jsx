import { useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Cpu, MemoryStick, Timer, Activity, RefreshCw, Download } from "lucide-react";
import { ResponsiveContainer, ComposedChart, Bar, Line, Tooltip, CartesianGrid, XAxis, YAxis } from "recharts";
import useAdminCsv from "./useAdminCsv.js";
import api from "../../services/api.js";
import "./systemHealth.css";

const root = "/admin/system/";
const names = { api: "Nexora API", mongodb: "MongoDB Atlas", gemini: "Gemini AI",
  authentication: "Authentication", documents: "Document processing", analytics: "Analytics persistence" };
const trafficNames = { all: "All API", normal: "Non-streaming", stream: "Streaming",
  authentication: "Authentication", generation: "AI generation", conversations: "Conversations",
  projects: "Projects", administration: "Administration", other: "Other" };
const charts = [
  ["API volume", { requests: "Received", completed: "Completed", cancelled: "Cancelled" }],
  ["Response latency · ms", { averageMs: "Mean", medianMs: "Median", p95Ms: "P95" }],
  ["HTTP status codes", { "1xx": "1xx", "2xx": "2xx", "3xx": "3xx", "4xx": "4xx", "5xx": "5xx" }, true],
  ["Stream completion · ms", { streamAverageMs: "Mean", streamMedianMs: "Median", streamP95Ms: "P95" }],
  ["Process memory · MiB", { rss: "Resident", heapUsed: "Heap used", heapTotal: "Allocated" }],
  ["Process CPU · % of one core", { cpuPercent: "Utilization" }],
  ["Event loop · ms", { loopP95Ms: "P95 delay" }],
  ["MongoDB · ms", { pingMs: "Ping" }],
];
const colors = ["var(--brand)", "var(--accent-secondary)", "var(--text-muted)", "var(--warning)", "var(--danger)"];
const fmt = (n, unit = "") => n == null ? "—" : n.toLocaleString(undefined, { maximumFractionDigits: 2 }) + unit;
const mib = n => n == null ? null : Math.round(n / 10485.76) / 100;
const utc = time => time == null ? "—" : new Date(time).toISOString().slice(0, 19).replace("T", " ");
const words = value => value?.replaceAll("_", " ");
const uptime = n => Math.floor(n / 86400) + "d " + Math.floor(n / 3600) % 24 + "h " + Math.floor(n / 60) % 60 + "m " + n % 60 + "s";

function useMonitoring(hours, page, incidents, auto) {
  const authorize = useOutletContext();
  const [revision, refresh] = useState(0);
  const [state, update] = useState({ busy: true });
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    let active = true, pending = false, timer, deferred = document.hidden;
    const controller = new AbortController();
    const get = (path, params) => api.get(root + path, { params, signal: controller.signal, timeout: 12000 })
      .then(response => response.data.data);
    async function load() {
      if (!active || pending || document.hidden) return;
      clearTimeout(timer);
      pending = true;
      update(old => ({ ...old, busy: true }));
      try {
        const results = await Promise.allSettled([get("health"), get("metrics", { hours, page }),
          get("incidents", { hours, page: incidents })]);
        if (!active) return;
        const blocked = results.find(r => [401, 403].includes(r.reason?.response?.status));
        if (blocked) return authorize(blocked.reason.response.status);
        if (results.some(r => r.status === "rejected")) throw Error();
        const [health, metrics, history] = results.map(r => r.value);
        if (!health.runtime) throw Error();
        if ([metrics, history].some(r => r.startedAt !== health.runtime.startedAt)) throw Error();
        setExpired(false);
        update({ health, metrics, history, hours, page, incidents, busy: false, refreshed: Date.now() });
      } catch {
        if (active) update(old => ({ ...old, busy: false, error: true }));
      } finally {
        pending = false;
        if (active && auto && !document.hidden) timer = setTimeout(load, 30000);
      }
    }
    function visibility() {
      clearTimeout(timer);
      if (!document.hidden && (auto || deferred)) { deferred = false; load(); }
    }
    document.addEventListener("visibilitychange", visibility);
    load();
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
      controller.abort();
    };
  }, [hours, page, incidents, auto, revision, authorize]);

  useEffect(() => {
    if (!state.health) return;
    const { servedAt, interval, time } = state.health;
    const remaining = 2000 * interval - (Date.parse(servedAt) - Date.parse(time));
    const timer = setTimeout(() => setExpired(true), Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [state.health]);
  const matches = state.hours === hours && state.page === page && state.incidents === incidents;
  const visible = matches ? state : { busy: state.busy, error: state.error };
  return { ...visible, stale: expired || state.error || state.health?.stale, refresh: () => refresh(n => n + 1) };
}

function Table({ title, heads, rows }) {
  return <div className="analytics-table" role="region" aria-label={title} tabIndex={0}>
    <table><thead><tr>{heads.map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, i) =>
        <td key={i}>{value}</td>)}</tr>)}</tbody></table>
  </div>;
}

function Status({ value }) {
  return <span className={"sys-status sys-" + value}>{value}</span>;
}

function Services({ checks, stale }) {
  const mongo = checks.find(row => row.service === "mongodb");
  const ai = checks.find(row => row.service === "gemini");
  function info(row) {
    if (row.service === "mongodb") return row.state + " · " + fmt(row.latency, " ms");
    if (row.service === "gemini") return row.samples == null ? "—" : row.samples + " requests · " + fmt(row.latency, " ms");
    const passive = ["analytics", "documents"].includes(row.service);
    return row.successes + row.failures ? (row.successes + row.failures) +
      (passive ? " operations · " + row.failures + " failed" : " responses · " + row.failures + " server errors") : "No recent activity";
  }
  return <>
    <div className="sys-title"><h2>{stale ? "Last observed services" : "Service health"}</h2>
      <small>{["operational", "degraded", "unavailable", "unknown"].map(name =>
        checks.filter(c => c.status === name).length + " " + name).join(" · ")}</small></div>
    <Table title="Service observations" heads={["Service", "Status", "Checked UTC", "Observation", "Issue"]}
      rows={checks.map(c => [names[c.service], <Status key="status" value={c.status} />, utc(c.checkedAt), info(c), words(c.issue) || "—"])} />
    <div className="sys-notes">
      <div><strong>Database connectivity</strong><p>Last successful check {utc(mongo.lastSuccess)} UTC</p>
        <p>{mongo.failures} consecutive failures · Last issue {words(mongo.lastFailure) || "—"}</p></div>
      <div><strong>Gemini · shared observations</strong>
        {ai.samples == null ? <p>Telemetry unavailable</p> : <>
          <p>Last {ai.minutes} min · {ai.successes} successful · {ai.failures} failed · {ai.timeouts} timeouts · {ai.limited} rate limits</p>
          <p>Last success {utc(ai.lastSuccess)} · Last failure {utc(ai.lastFailure)} UTC · Minimum {ai.minimum} samples</p>
        </>}</div>
    </div>
  </>;
}

function Snapshot({ health, stale }) {
  const { runtime: r, http } = health;
  return <>
    <dl className="admin-cards">
      {[[Cpu, "Process CPU", fmt(r.cpuPercent, "%"), "One core = 100%"],
        [MemoryStick, "Resident memory", fmt(mib(r.rss), " MiB"), "Node.js process"],
        [Activity, "Heap utilization", fmt(r.heapPercent, "%"), fmt(mib(r.heapUsed)) + " / " + fmt(mib(r.heapTotal)) + " MiB"],
        [Timer, "Event-loop P95", fmt(r.loopP95Ms, " ms"), "10 ms sampling resolution"]].map(([Icon, label, value, note]) =>
          <div key={label}><dt><Icon size={16} />{label}</dt><dd>{value}</dd><small>{note}</small></div>)}
    </dl>
    <p>Started {utc(r.startedAt)} UTC · Uptime {uptime(r.uptimeSeconds)} · Node.js {r.node} · Nexora {r.application} · {r.environment}</p>
    <Services checks={health.checks} stale={stale} />
    <h2>API performance</h2>
    <p>Last {fmt(r.intervalMs / 1000, " s")} · {http.all.requests} received · {http.all.completed} completed · {http.all.cancelled} cancelled
      {" · "}{fmt(http.all.clientErrorRate, "%")} client errors · {fmt(http.all.serverErrorRate, "%")} server errors</p>
    <details><summary>Request categories and latency</summary>
      <Table title="API performance" heads={["Traffic", "Received", "Completed", "Cancelled", "Mean ms", "Median ms", "P95 ms", "1xx", "2xx", "3xx", "4xx", "5xx"]}
        rows={Object.entries(http).map(([key, row]) => [trafficNames[key], ...["requests","completed","cancelled","averageMs","medianMs","p95Ms","1xx","2xx","3xx","4xx","5xx"].map(k => fmt(row[k]))])} />
    </details>
  </>;
}

function Chart({ spec, data }) {
  const [title, keys, stacked] = spec;
  const Series = stacked ? Bar : Line;
  const fields = Object.entries(keys);
  const available = data.some(row => fields.some(([k]) => row[k] != null));
  return <figure aria-label={title}>
    <figcaption>{title}</figcaption>
    <div className="analytics-legend">{fields.map(([k, name], i) =>
      <span key={k} style={{ "--series": colors[i] }}>{name}</span>)}</div>
    <div className="analytics-plot">{!available ? <p>No measurements</p> :
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <ComposedChart data={data} accessibilityLayer margin={{ right: 16, top: 8 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="time" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={value => utc(value).slice(11, 16)}
            minTickGap={24} axisLine={false} tickLine={false} stroke="var(--text-muted)" />
          <YAxis width={48} axisLine={false} tickLine={false} stroke="var(--text-muted)"
            tickFormatter={value => value.toLocaleString("en", { notation: "compact" })} />
          <Tooltip labelFormatter={value => utc(value) + " UTC"} isAnimationActive={false}
            contentStyle={{ background: "var(--floating)", borderColor: "var(--line)", borderRadius: 8 }}
            itemStyle={{ color: "var(--text)" }} />
          {fields.map(([key, name], i) => <Series dataKey={key} key={key} name={name} isAnimationActive={false}
            fill={colors[i]} stroke={colors[i]} {...(stacked ? { stackId: "codes", maxBarSize: 20 } :
              { dot: data.length < 12, strokeWidth: 2, connectNulls: false })} />)}
        </ComposedChart>
      </ResponsiveContainer>}</div>
  </figure>;
}

function Pager({ result, set, disabled }) {
  return <div className="sys-pager">
    <button disabled={disabled || result.page <= 1} onClick={() => set(result.page - 1)}>Newer</button>
    <small>Page {result.page}</small>
    <button disabled={disabled || !result.hasMore} onClick={() => set(result.page + 1)}>Older</button>
  </div>;
}

function History({ metrics, history, setPage, setIncidentPage, busy }) {
  const data = useMemo(() => {
    const rows = [];
    for (const point of [...metrics.rows].reverse()) {
      const time = Date.parse(point.time);
      if (time - rows.at(-1)?.time > metrics.interval * 1500)
        rows.push({ time: time - metrics.interval * 1000, gap: true });
      rows.push({ ...point, time, rss: mib(point.rss), heapUsed: mib(point.heapUsed), heapTotal: mib(point.heapTotal) });
    }
    return rows;
  }, [metrics]);
  return <>
    <div className="sys-title"><h2>Measurement history</h2><Pager result={metrics} set={setPage} disabled={busy} /></div>
    {data.length ? <>
      <p>{utc(data[0].time)} – {utc(data.at(-1).time)} UTC · Response latency excludes streams. Blank intervals indicate missing samples.</p>
      <div className="analytics-grid">{charts.map(spec => <Chart spec={spec} data={data} key={spec[0]} />)}</div>
      <details><summary>View measurement tables</summary>
        {charts.map(([title, fields]) => <div key={title}><strong>{title}</strong>
          <Table title={title} heads={["UTC", ...Object.values(fields)]}
            rows={data.map(row => [utc(row.time), ...Object.keys(fields).map(key => fmt(row[key]))])} /></div>)}
      </details>
    </> : <p>No saved measurements for this process and period.</p>}
    <div className="sys-title"><h2>Incident history</h2><Pager result={history} set={setIncidentPage} disabled={busy} /></div>
    {history.rows.length ? <Table title="Incidents" heads={["Service","Severity","Category","Started UTC","Recovered UTC","State"]}
      rows={history.rows.map(row => [names[row.service], <Status key="severity" value={row.severity} />, words(row.category),
        utc(row.startedAt), utc(row.recoveredAt), row.state])} /> : <p>No incidents started in this period.</p>}
  </>;
}

export default function SystemHealth() {
  const [hours, setHours] = useState("1");
  const [page, setPage] = useState(1);
  const [incidentPage, setIncidentPage] = useState(1);
  const [auto, setAuto] = useState(false);
  const csv = useAdminCsv();
  const { health, busy, stale, error, refreshed, metrics, history, refresh } = useMonitoring(hours, page, incidentPage, auto);
  const download = () => csv.download(root.slice(0,-1), { hours }, "nexora-system.csv");
  return <section className="system-health" aria-busy={busy}>
    {csv.error && <p role="alert">{csv.error}</p>}
    <div className="admin-heading">
      <label><input type="checkbox" role="switch" checked={auto} disabled={busy} onChange={e => setAuto(e.target.checked)} /> Auto-refresh · 30 s</label>
      <select aria-label="History period" value={hours} disabled={busy} onChange={event => {
        setHours(event.target.value); setPage(1); setIncidentPage(1);
      }}>
        {[1,6,24,168].map(n => <option key={n} value={n}>Last {n === 168 ? "7 days" : n === 1 ? "hour" : n + " hours"}</option>)}
      </select>
      <button disabled={busy} onClick={refresh}><RefreshCw size={15} />Refresh</button>
      <button disabled={busy || csv.saving || error || !metrics?.rows.length} onClick={download}><Download size={15} />{csv.saving ? "Exporting..." : "Export CSV"}</button>
    </div>
    <p role="status">{busy ? "Refreshing… " : ""}{refreshed && "Last successful refresh " + utc(refreshed) + " UTC"}
      {health && " · Sample " + utc(health.time) + " UTC · Every " + health.interval + " s"}</p>
    {error && <p role="alert">Refresh failed. {health && "Displayed measurements are stale."} Try again.</p>}
    {stale && !error && <p role="alert">Stale sample. These readings may no longer reflect current conditions.</p>}
    {busy && !health && <div className="admin-cards">{[1,2,3,4].map(i => <div key={i}><span className="admin-skeleton" /></div>)}</div>}
    {health && <>
      <p>Current server process only · History since restart, retained for {health.days} days · Host totals excluded</p>
      {health.historyWriteFailed && <p role="alert">Some monitoring records could not be saved.</p>}
      <Snapshot health={health} stale={stale} />
      <History metrics={metrics} history={history} setPage={setPage} setIncidentPage={setIncidentPage} busy={busy} />
    </>}
  </section>;
}
