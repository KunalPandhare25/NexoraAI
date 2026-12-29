import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { RefreshCw, Download } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import Modal from "../../components/common/Modal.jsx";
import useAdminCsv from "./useAdminCsv.js";
import api from "../../services/api.js";
import "./security.css";

const tabs = ["Security Overview", "Security Events", "Administrative Actions"];
const urls = ["/admin/security/overview", "/admin/security/events", "/admin/audit-logs"];
const metrics = { events: "Recorded events", login: "Successful logins", failed: "Failed logins",
  actions: "Administrative actions", limited: "Rate-limited requests", unauthorized: "Unauthorized attempts",
  sessions: "Session events", high: "High & critical events" };
const colors = ["var(--brand)", "var(--warning)"];
const words = s => s.replaceAll("_", " ");
const utc = s => new Date(s).toISOString().slice(0,19).replace("T"," ");
const fmt = n => n == null ? "—" : n.toLocaleString();
const distribution = obj => Object.entries(obj).map(([label, count]) => ({ label, count }));

function Chart({ title, rows, series, horizontal = false }) {
  return <figure>
    <figcaption>{title}</figcaption>
    <div className="analytics-legend">{Object.entries(series).map(([key,label],i) =>
      <span key={key} style={{ "--series": colors[i] }}>{label}</span>)}</div>
    <div className="analytics-plot">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} accessibilityLayer layout={horizontal ? "vertical" : "horizontal"}>
          <CartesianGrid vertical={horizontal} horizontal={!horizontal} stroke="var(--line)" />
          <XAxis type={horizontal ? "number" : "category"} dataKey={horizontal ? undefined : "label"}
            allowDecimals={false} tickLine={false} stroke="var(--text-muted)" minTickGap={12} />
          <YAxis interval={horizontal ? 0 : "preserveEnd"} width={horizontal ? 150 : 44} type={horizontal ? "category" : "number"}
            dataKey={horizontal ? "label" : undefined} allowDecimals={false} stroke="var(--text-muted)" axisLine={false} tickLine={false}/>
          <Tooltip isAnimationActive={false} cursor={{ fill: "var(--brand-soft)" }}
            contentStyle={{ background: "var(--surface)", borderColor: "var(--line)" }}
            itemStyle={{ color: "var(--text)" }} />
          {Object.entries(series).map(([key,label],i) => <Bar key={key} name={label} dataKey={key}
            radius={horizontal ? [0,4,4,0] : [4,4,0,0]} maxBarSize={44} fill={colors[i]} isAnimationActive={false}/>)}
        </BarChart>
      </ResponsiveContainer>
    </div>
    <details><summary>View data table</summary><div className="analytics-table" tabIndex={0}>
      <table><caption>{title}</caption><thead><tr><th>Group</th>{Object.values(series).map(v =>
        <th key={v}>{v}</th>)}</tr></thead><tbody>{rows.map(r => <tr key={r.label}>
          <th>{r.label}</th>{Object.keys(series).map(k => <td key={k}>{fmt(r[k])}</td>)}</tr>)}</tbody></table>
    </div></details>
  </figure>;
}

function Overview({ data }) {
  const { totals, prior, timeline, categories, severity, diagnostics } = data;
  const hourly = timeline.length > 1 && Date.parse(timeline[1].time)-Date.parse(timeline[0].time) < 86400000;
  const rows = timeline.map(r => ({ ...r, label: utc(r.time).slice(5,hourly ? 16 : 10) }));
  const unit = hourly ? "hourly" : "daily";
  return <>
    {diagnostics.failures > 0 && <p role="alert">Incomplete telemetry · {diagnostics.failures} writes failed on this process. Last failure {utc(diagnostics.lastFailure)} UTC.</p>}
    {(data.partial || data.auditPartial) && <p>Partial coverage. Earliest retained event {data.first ? utc(data.first) : "unavailable"} ·
      Earliest action {data.firstAudit ? utc(data.firstAudit) : "unavailable"}. Earlier activity is unknown.</p>}
    <dl className="admin-cards">{Object.entries(metrics).map(([key,label]) =>
      <div key={key}><dt>{label}</dt><dd>{fmt(totals[key])}</dd>
        <small>{prior[key] == null ? "Prior period unavailable" : fmt(prior[key]) + " in prior period"}</small></div>)}</dl>
    <p>Times in UTC · Bars start at the indicated time. A dash means unavailable. Alerts are indicators only.</p>
    <div className="analytics-grid">
      {totals.events != null && <>
        <Chart title={"Security activity · " + unit} rows={rows} series={{ events: "Events" }}/>
        <Chart title="Authentication outcomes" rows={rows} series={{ login: "Successful", failed: "Failed" }}/>
        <Chart horizontal title="Events by category" rows={distribution(categories)} series={{ count: "Events" }}/>
        <Chart title="Severity distribution" rows={distribution(severity)} series={{ count: "Events" }}/>
      </>}
      {totals.actions != null && <Chart title="Administrative activity" rows={rows} series={{ actions: "Actions" }}/>}
    </div>
  </>;
}

function Records({ data, audit, move }) {
  const [selected, select] = useState(null);
  const columns = audit ? ["timestamp","administrator","target","action","reason","outcome"] :
    ["timestamp","type","category","account","severity","outcome"];
  return <>
    {data.failures > 0 && <p role="alert">Security logging is incomplete on this process.</p>}
    {data.rows.length ? <div className="analytics-table" tabIndex={0} role="region" aria-label="Log entries">
      <table><thead><tr>{columns.map(k => <th key={k}>{k === "timestamp" ? "Timestamp UTC" : k}</th>)}
        {!audit && <th>Details</th>}</tr></thead>
        <tbody>{data.rows.map(row => <tr key={row.id}>
          {columns.map(k => <td key={k} data-level={k === "severity" ? row[k] : undefined}>
            {k === "timestamp" ? utc(row[k]) : ["type","action"].includes(k) ? words(row[k]) : row[k] || "—"}</td>)}
          {!audit && <td><button onClick={() => select(row)}>Details</button></td>}</tr>)}</tbody>
      </table></div> : <p>No records match this period and filters.</p>}
    <div className="admin-heading"><button disabled={data.page === 1} onClick={() => move(data.page-1)}>Previous</button>
      Page {data.page}<button disabled={!data.more} onClick={() => move(data.page+1)}>Next</button></div>
    {selected && <Modal open title="Event details" onClose={() => select(null)}>
      <dl className="security-details">{["id","timestamp","type","category","severity","outcome","account","description","route","correlation","explanation"]
        .map(k => selected[k] && <div key={k}><dt>{k}</dt><dd>{selected[k]}</dd></div>)}</dl></Modal>}
  </>;
}

export default function Security() {
  const authorize = useOutletContext();
  const [tab, setTab] = useState(0);
  const [range, setRange] = useState({ days: "7" });
  const [filters, setFilters] = useState({});
  const [revision, refresh] = useState(0);
  const [state, update] = useState({});
  const csv = useAdminCsv();
  const [dirty, setDirty] = useState(false);
  const params = JSON.stringify({ ...range, ...filters });
  const key = [tab,params,revision].join("/");
  const { data, error } = state.key === key ? state : {};
  const custom = !range.days;
  const [today] = useState(() => utc(Date.now()).slice(0,10));
  const invalid = custom && (!range.from || !range.to || range.from > range.to ||
    Date.parse(range.to)-Date.parse(range.from) >= 90*86400000 || range.to > today);
  useEffect(() => {
    if (invalid) return;
    const controller = new AbortController();
    api.get(urls[tab], { params: JSON.parse(params), signal: controller.signal, timeout: 15000 })
      .then(({ data: body }) => {
        if (controller.signal.aborted) return;
        if (tab ? !body.data?.rows : !body.data?.totals) throw Error();
        update({ key, data: body.data, refreshed: utc(Date.now()) });
      }).catch(e => {
        if (controller.signal.aborted) return;
        const status = e.response?.status;
        if ([401,403].includes(status)) return authorize(status);
        update({ key, error: true });
      });
    return () => controller.abort();
  }, [key, params, tab, invalid, authorize]);

  function exportRows() {
    const query = JSON.parse(params);
    delete query.page;
    const suffix = range.days ? range.days + "d" : range.from + "_" + range.to;
    return csv.download(tab === 1 ? "/admin/security" : urls[2], query,
      "nexora-" + (tab === 1 ? "security-" : "audit-logs-") + suffix + ".csv");
  }
  function change(next) {
    setRange(next);
    setFilters({ ...filters, page: undefined });
  }
  return <section className="security">
    <div className="admin-heading"><div className="security-tabs">{tabs.map((name,i) =>
      <button key={name} aria-pressed={tab === i} onClick={() => {
        if (tab !== i) { setTab(i); setFilters({}); setDirty(false); }
      }}>{name}</button>)}</div>
      <button disabled={invalid || (!data && !error)} onClick={() => refresh(revision+1)}><RefreshCw size={15}/>Refresh</button></div>
    <div className="admin-heading">
      <select aria-label="Reporting period" value={range.days || "custom"} onChange={e =>
        change(e.target.value === "custom" ? { from: "", to: "" } : { days: e.target.value })}>
        <option value="1">Last 24 hours</option><option value="7">Last 7 days</option>
        <option value="30">Last 30 days</option><option value="custom">Custom UTC dates</option></select>
      {custom && ["from","to"].map(k => <label key={k}>{k} <input type="date" value={range[k]}
        onChange={e => change({ ...range, [k]: e.target.value })}/></label>)}
      {data && <p>Last successful refresh · {state.refreshed} UTC</p>}
    </div>
    {tab > 0 && <div className="admin-heading"><form key={tab + JSON.stringify({...filters,page:undefined})}
      onChange={() => setDirty(true)}
      onSubmit={e => { e.preventDefault(); setDirty(false); setFilters(Object.fromEntries([...new FormData(e.currentTarget)].filter(([,v])=>v))); }}>
      <input name="search" aria-label="Search" placeholder={tab === 1 ? "Event or ID" : "Action, reason or ID"} maxLength={80} defaultValue={filters.search}/>
      {Object.entries(data?.filters || state.data?.filters || {}).filter(([k]) => (k === "action") === (tab === 2)).map(([k,list]) =>
        <select key={k} name={k} aria-label={k} defaultValue={filters[k]}><option value="">Any {k}</option>
          {list.map(v => <option value={v} key={v}>{words(v)}</option>)}</select>)}
      <select name="order" aria-label="Sort by timestamp" defaultValue={filters.order}>
        <option value="desc">Newest first</option><option value="asc">Oldest first</option></select>
      <button>Apply</button><button type="reset" onClick={() => { setDirty(false); setFilters({}); setRange({ days:"7" }); }}>Reset</button>
    </form><button disabled={!data || dirty || csv.saving} onClick={exportRows}><Download size={15}/>
      {csv.saving ? "Exporting…" : "Export CSV"}</button></div>}
    {dirty && <p role="status">Apply filters to update the results and export.</p>}
    {csv.error && <p role="alert">{csv.error}</p>}
    {invalid ? <p>Select up to 90 UTC dates through today.</p> : error ? <p role="alert">Could not load records. Use Refresh to retry.</p> :
      !data ? <p role="status">Loading records…<span className="admin-skeleton"/></p> :
      tab === 0 ? <Overview data={data}/> : <Records data={data} audit={tab === 2} move={page => setFilters({ ...filters, page })}/>}
  </section>;
}
