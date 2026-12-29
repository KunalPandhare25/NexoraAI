import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { ResponsiveContainer, ComposedChart, Line, Area, Bar, XAxis, YAxis, Tooltip,
  CartesianGrid, PieChart, Pie } from "recharts";
import api from "../../services/api.js";

const names = {
  users: "Registrations", activeUsers: "Active users", conversations: "Conversations",
  userMessages: "User messages", aiResponses: "Completed AI replies", projects: "Projects",
  projectFiles: "Project files", savedMessages: "Saved messages", sharedConversations: "Share links",
};
const colors = ["var(--brand)", "var(--accent-secondary)"];
const fmt = n => n == null ? "Unavailable" : n.toLocaleString();
const iso = date => date.toISOString().slice(0, 10);
const rangeText = ({ start, end }) => start + " – " + end;
const tooltip = <Tooltip isAnimationActive={false} contentStyle={{ background: "var(--floating)",
  borderColor: "var(--line)", borderRadius: 8 }} itemStyle={{ color: "var(--text)" }} />;

function Chart({ title, rows, fields, type: Series }) {
  const unavailable = rows.every(row => row[fields[0]] == null);
  const pie = !Series;
  const values = pie && fields.map((key, index) => ({ name: key === "enabled" ? "Enabled" : "Disabled",
    value: rows[0][key], fill: colors[index] }));
  return <figure aria-label={title}>
    <figcaption>{title}</figcaption>
    <div className="analytics-legend">
      {fields.map((key, index) => <span key={key} style={{ "--series": colors[index] }}>
        {pie ? values[index].name + " " + fmt(values[index].value) : names[key]}
      </span>)}
    </div>
    <div className="analytics-plot">
      {unavailable || (pie && !values.some(v => v.value)) ?
        <p>{unavailable ? "Activity unavailable" : "No accounts"}</p> :
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          {pie ? <PieChart accessibilityLayer>
            <Pie data={values} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="90%"
              stroke="var(--surface)" isAnimationActive={false} />{tooltip}
          </PieChart> : <ComposedChart data={rows} accessibilityLayer margin={{ top: 8, right: 14 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="date" tickFormatter={s => s.slice(5)} minTickGap={20} tickLine={false}
              stroke="var(--text-muted)" axisLine={false} />
            <YAxis allowDecimals={false} domain={[0, max => Math.max(1, max)]} width={42}
              tickFormatter={n => n.toLocaleString("en", { notation: "compact" })}
              stroke="var(--text-muted)" axisLine={false} tickLine={false} />
            {tooltip}
            {fields.map((key, index) => <Series key={key} dataKey={key} name={names[key]}
              stroke={colors[index]} fill={colors[index]} isAnimationActive={false}
              {...(Series === Bar ? { stackId: "total", maxBarSize: 32 } :
                { strokeWidth: 2, dot: rows.length <= 14, fillOpacity: 0.16 })} />)}
          </ComposedChart>}
        </ResponsiveContainer>}
    </div>
  </figure>;
}

function Change({ report, field }) {
  const delta = report.changes[field];
  const previous = report.previous[field];
  return <small>{delta == null ? previous === 0 && report.current[field] != null
    ? "Previous 0" : "Unavailable" : (delta > 0 ? "+" : "") + delta + "%"}</small>;
}

function Report({ report, detailed }) {
  const { daily, lifetime, current, previous, period } = report;
  const summary = Object.keys(names);
  const breakdown = <details open={detailed}><summary>Daily breakdown</summary>
      <div className="analytics-table" tabIndex={0} role="region" aria-label="Daily chart values">
        <table><thead><tr><th>Date (UTC)</th>{summary.map(key => <th key={key}>{names[key]}</th>)}</tr></thead>
          <tbody>{daily.map(row => <tr key={row.date}><th scope="row">{row.date}</th>
            {summary.map(key => <td key={key}>{fmt(row[key])}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>;
  return <>
    <p>{rangeText(period.current)} UTC · Compared with {rangeText(period.previous)} UTC</p>
    {period.partial && <p>Partial final days through {period.current.endExclusive.slice(11, 19)} UTC in both periods.</p>}
    {summary.every(k => current[k] === 0) && <p role="status">No activity in this period.</p>}
    <dl className="admin-cards">
      {["users", "activeUsers", "conversations", "aiResponses"].map(field => <div key={field}>
        <dt>{names[field]}</dt><dd>{fmt(current[field])}</dd><Change report={report} field={field} />
      </div>)}
    </dl>
    <div className="analytics-totals">
      <strong>Lifetime records</strong>
      {["users", "conversations", "messages", "projects"].map(key => <span key={key}>
        {key === "users" ? "Users" : key === "messages" ? "Messages" : names[key]} <b>{fmt(lifetime[key])}</b>
      </span>)}
    </div>
    {detailed && breakdown}
    <div className="analytics-grid">
      <Chart title="User growth" rows={daily} fields={["users"]} type={Line} />
      <Chart title="Daily active users" rows={daily} fields={["activeUsers"]} type={Area} />
      <Chart title="Conversation activity" rows={daily} fields={["conversations"]} type={Bar} />
      <Chart title="Message activity" rows={daily} fields={["userMessages", "aiResponses"]} type={Bar} />
      <Chart title="Project creation" rows={daily} fields={["projects"]} type={Line} />
      <Chart title="Account status today" rows={[lifetime]} fields={["enabled", "disabled"]} />
    </div>
    <p>Daily values use UTC. Active users are distinct registered senders. Account status shows current access.
      Activity is unavailable where guest imports prevent reliable attribution.</p>
    <div className="analytics-table" tabIndex={0} role="region" aria-label="Metric comparisons">
      <table><caption>Platform metrics</caption>
        <thead><tr><th>Metric</th><th>Selected</th><th>Previous</th><th>Change</th><th>Lifetime</th></tr></thead>
        <tbody>{summary.map(key => <tr key={key}><th scope="row">{names[key]}</th>
          <td>{fmt(current[key])}</td><td>{fmt(previous[key])}</td>
          <td><Change report={report} field={key} /></td><td>{key === "activeUsers" ? "Period only" : fmt(lifetime[key])}</td></tr>)}</tbody>
      </table>
    </div>
    <p>Counts reflect retained records, including imported prompts, archived chats and revoked or expired links.
      Percentages require a nonzero baseline.</p>
    {!detailed && breakdown}
  </>;
}

export default function Analytics({ detailed }) {
  const authorize = useOutletContext();
  const [query, setQuery] = useState({ range: "30" });
  const [range, setRange] = useState("30");
  const [today] = useState(() => iso(new Date()));
  const [start, setStart] = useState(() => iso(new Date(Date.parse(today) - 6 * 86400000)));
  const [end, setEnd] = useState(today);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const invalid = range === "custom" && (!start || !end || start > end || end > today ||
    Date.parse(end) - Date.parse(start) >= 90 * 86400000);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.get("/admin/analytics", { params: query, signal }).then(({ data: { data } }) => {
      if (!Array.isArray(data?.daily) || !data.period || !data.current || !data.lifetime) throw Error();
      if (!signal.aborted) setReport(data);
    }).catch(err => {
      if (signal.aborted) return;
      const status = err.response?.status;
      if ([401, 403].includes(status)) authorize(status);
      else setError(true);
    }).finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, authorize]);

  function load(value) {
    setLoading(true);
    setError(false);
    setQuery(value === "custom" ? { range: value, start, end } : { range: value });
  }
  return <section aria-busy={loading}>
    <div className="admin-heading">
      <div><h2>{detailed ? "Activity by day" : "Platform activity"}</h2>
        <p role="status">{report ? "Last refreshed " + report.generatedAt.slice(0, 19).replace("T", " ") + " UTC"
          : loading ? "Loading totals…" : "No snapshot available"}</p>
      </div>
      <form onSubmit={event => { event.preventDefault(); if (!invalid) load(range); }}>
        <select aria-label="Reporting period" value={range} onChange={event => {
          const value = event.target.value;
          setRange(value);
          if (value !== "custom") load(value);
        }}>
          {[7, 30, 90].map(n => <option key={n} value={n}>Last {n} days</option>)}
          <option value="custom">Custom dates</option>
        </select>
        {range === "custom" && <>
          <input type="date" aria-label="Start date UTC" required value={start} onChange={e => setStart(e.target.value)} />
          <input type="date" aria-label="End date UTC" required value={end} onChange={e => setEnd(e.target.value)} />
        </>}
        <button disabled={loading || invalid}><RefreshCw size={15} />Refresh</button>
      </form>
    </div>
    {invalid && <p role="alert">Choose 1–90 consecutive UTC days ending today or earlier.</p>}
    {error && <p role="alert">Could not refresh totals. {report && "Showing the last successful period."} Try again.</p>}
    {report ? <Report report={report} detailed={detailed} /> : loading &&
      <div className="admin-cards">{[1,2,3,4].map(n => <div key={n}><span className="admin-skeleton" /></div>)}</div>}
  </section>;
}
