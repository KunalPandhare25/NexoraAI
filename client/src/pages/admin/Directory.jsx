import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Download, RefreshCw, ArrowDown, ArrowUp, Search, UserRound, Ban, Check, LogOut } from "lucide-react";
import Modal from "../../components/common/Modal.jsx";
import Button from "../../components/common/Button.jsx";
import ActionMenu from "../../components/chat/ActionMenu.jsx";
import useAdminCsv from "./useAdminCsv.js";
import api from "../../services/api.js";
import useToast from "../../hooks/useToast.js";
import "./directory.css";

const base = "/admin/users";
const labels = { details: "Account details", suspend: "Suspend account", reactivate: "Reactivate account", revoke: "Revoke sessions" };
const counters = { conversations: "Conversations", messages: "Messages", projects: "Projects",
  projectFiles: "Project files", savedMessages: "Saved messages", sharedConversations: "Share links" };
const date = value => value ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Never";
const defaults = { search: "", status: "", role: "", from: "", to: "", sort: "createdAt", order: "desc" };
const params = filters => Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
const status = user => <span className={user.isActive ? "ud-enabled" : "ud-suspended"}>{user.isActive ? "Enabled" : "Suspended"}</span>;

function AccountDialog({ user, action, close, done }) {
  const [detail, setDetail] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const authorize = useOutletContext();
  const url = base + "/" + user.id;
  useEffect(() => {
    if (action !== "details") return;
    const controller = new AbortController();
    api.get(url, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setDetail(data.data);
    }).catch(err => {
      if (controller.signal.aborted) return;
      if ([401,403].includes(err.response?.status)) authorize(err.response.status);
      else setError("Could not load account details.");
    });
    return () => controller.abort();
  }, [action, url, authorize]);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action === "revoke") await api.post(url + "/revoke-sessions", { confirmed: true });
      else await api.patch(url + "/status", { confirmed: true, isActive: action === "reactivate",
        ...(action === "suspend" && { reason: reason.trim() }) });
      done(action);
    } catch (err) {
      setBusy(false);
      const status = err.response?.status;
      if (status === 401 || (status === 403 && err.response.data?.message === "Access denied.")) return authorize(status);
      setError(status === 409 ? "Account changed. Refresh the directory." : "Could not confirm this change. Refresh and check the account.");
    }
  }
  const account = detail?.user ?? user;
  return <Modal open title={labels[action]} onClose={() => !busy && close()}>
    <div className="ud-dialog">
      <strong>{account.fullName}</strong><p>{account.email}</p>
      {action === "details" ? detail ? <dl>
        {Object.entries({ Role: account.role, Status: status(account), Registered: date(account.createdAt),
          "Last login": date(account.lastLogin) }).map(([key, value]) =>
          <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
        {Object.entries(counters).map(([key, label]) =>
          <div key={key}><dt>{label}</dt><dd>{detail.counts[key]}</dd></div>)}
      </dl> : !error && <p role="status">Loading details…</p> : <>
        <p>{action === "suspend" ? "This signs the user out everywhere and blocks sign-in. Their data is preserved." :
          action === "reactivate" ? "The user can sign in again. Revoked sessions stay closed." :
          "This signs the user out on all devices. They can sign in again."}</p>
        {action === "suspend" && <label>Suspension reason
          <textarea required rows={3} maxLength={240} value={reason} disabled={busy} onChange={event => setReason(event.target.value)} />
        </label>}
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="modal__actions">
        <Button variant="secondary" disabled={busy} onClick={close}>{action === "details" ? "Close" : "Cancel"}</Button>
        {action !== "details" && <Button loading={busy} disabled={action === "suspend" && !reason.trim()}
          onClick={confirm}>Confirm {labels[action].toLowerCase()}</Button>}
      </div>
    </div>
  </Modal>;
}

export default function Directory() {
  const authorize = useOutletContext();
  const { notify } = useToast();
  const [filters, setFilters] = useState(defaults);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(false);
  const [dialog, setDialog] = useState(null);
  const csv = useAdminCsv();
  const invalid = Boolean(filters.to && filters.from > filters.to);
  function refresh(next = page) {
    setError(false);
    setResult(null);
    setPage(next);
    setRevision(n => n + 1);
  }
  function change(key, value) {
    setFilters(current => ({ ...current, [key]: value }));
    refresh(1);
  }
  useEffect(() => {
    if (invalid) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      api.get(base, { params: { ...params(filters), page }, signal }).then(({ data }) => {
        if (!signal.aborted) setResult(data.data);
      }).catch(err => {
        if (signal.aborted) return;
        if ([401, 403].includes(err.response?.status)) authorize(err.response.status);
        else setError(true);
      });
    }, filters.search ? 300 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [filters, page, revision, invalid, authorize]);

  const download = () => csv.download(base, params(filters), "nexora-users.csv",
    () => notify({ title: "CSV download started" }));
  const control = key => ({ value: filters[key], onChange: e => change(key, e.target.value) });
  const pages = result ? Math.max(1, Math.ceil(result.matched / result.limit)) : 1;
  return <section className="ud">
    {csv.error && <p role="alert">{csv.error}</p>}
    <div className="admin-heading">
      <div className="ud-summary">{[["total", "Accounts"], ["enabled", "Enabled"], ["suspended", "Suspended"]].map(([key, label]) =>
        <span key={key}><b>{result?.[key]?.toLocaleString() ?? "—"}</b> {label}</span>)}</div>
      <div className="ud-tools">
        <button disabled={!result && !error} onClick={() => refresh()}><RefreshCw size={15} />Refresh</button>
        <button onClick={download} disabled={!result?.matched || csv.saving} title="Up to 1,000 matching accounts">
          <Download size={15} />{csv.saving ? "Exporting…" : "Export CSV"}</button>
      </div>
    </div>
    <div className="ud-filters">
      <label className="ud-search"><Search size={16} /><input aria-label="Search accounts" type="search" maxLength={100}
        placeholder="Search name or email" {...control("search")} /></label>
      <select aria-label="Account status" {...control("status")}><option value="">All statuses</option>
        <option value="enabled">Enabled</option><option value="suspended">Suspended</option></select>
      <select aria-label="Account role" {...control("role")}><option value="">All roles</option>
        <option value="admin">Admin</option><option value="user">User</option></select>
      <select aria-label="Sort by" {...control("sort")}><option value="createdAt">Registered</option>
        <option value="fullName">Name</option><option value="lastLogin">Last login</option></select>
      <button aria-label="Reverse sort" title={filters.order === "desc" ? "Descending" : "Ascending"}
        onClick={() => change("order", filters.order === "asc" ? "desc" : "asc")}>
        {filters.order === "asc" ? <ArrowUp size={16} /> : <ArrowDown size={16} />}</button>
      <div className="ud-dates">Registered (UTC)
        <input type="date" aria-label="Registered from" {...control("from")} /> to
        <input type="date" aria-label="Registered through" {...control("to")} />
        <button onClick={() => { setFilters(defaults); refresh(1); }}>Reset</button>
      </div>
    </div>
    {invalid ? <p role="alert">Choose an end date on or after the start date.</p> :
      error ? <p role="alert">Unable to load accounts. Use Refresh to try again.</p> :
      !result ? <p role="status">Loading accounts…<span className="admin-skeleton" /></p> : <>
        {!result.users.length ? <p role="status">No accounts found.</p> :
        <table aria-label="User directory">
          <thead><tr>{["Account", "Role", "Status", "Registered", "Last login", "Actions"].map(name => <th key={name}>{name}</th>)}</tr></thead>
          <tbody>{result.users.map(user => <tr key={user.id}>
            <td><div className="ud-person"><span className="avatar" aria-hidden="true">
              {user.fullName.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase()}</span>
              <div><strong>{user.fullName}</strong><small>{user.email}</small></div></div></td>
            <td data-label="Role">{user.role === "admin" ? "Admin" : "User"}</td>
            <td data-label="Status">{status(user)}</td>
            <td data-label="Registered">{date(user.createdAt)}</td><td data-label="Last login">{date(user.lastLogin)}</td>
            <td><ActionMenu label={"Actions for " + user.email} closeOnSelect>
              {["details", ...(user.role === "user" ? [user.isActive ? "suspend" : "reactivate", "revoke"] : [])].map(action => {
                const Icon = { details: UserRound, suspend: Ban, reactivate: Check, revoke: LogOut }[action];
                return <button key={action} onClick={() => setDialog({ user, action })}><Icon size={15} />{labels[action]}</button>;
              })}
            </ActionMenu></td>
          </tr>)}</tbody>
        </table>}
        <footer><span>{result.matched} {result.matched === 1 ? "match" : "matches"} · Page {page} of {pages}</span>
          <button disabled={page <= 1} onClick={() => refresh(page - 1)}>Previous</button>
          <button disabled={page >= pages} onClick={() => refresh(page + 1)}>Next</button>
        </footer>
      </>}
    {dialog && <AccountDialog {...dialog} close={() => setDialog(null)} done={action => {
      setDialog(null);
      notify({ title: { suspend: "Account suspended", reactivate: "Account reactivated", revoke: "Sessions revoked" }[action] });
      refresh(1);
    }} />}
  </section>;
}
