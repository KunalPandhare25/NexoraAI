import Deferred from "../../components/common/Deferred.jsx";
import { lazy, Suspense, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { LayoutDashboard, Users, ChartNoAxesColumn, Activity, ScrollText, ArrowLeft,
  Cpu, PanelLeft } from "lucide-react";
import BrandLogo from "../../components/common/BrandLogo.jsx";
import ThemeToggle from "../../components/common/ThemeToggle.jsx";
import ProfileMenu from "../../components/layout/ProfileMenu.jsx";
import useAuth from "../../hooks/useAuth.js";
import useConversations from "../../hooks/useConversations.js";
import useToast from "../../hooks/useToast.js";

import "./admin.css";

const Analytics = lazy(() => import("./Analytics.jsx"));
const Security = lazy(() => import("./Security.jsx"));
const Directory = lazy(() => import("./Directory.jsx"));
const AIUsage = lazy(() => import("./AIUsage.jsx"));
const SystemHealth = lazy(() => import("./SystemHealth.jsx"));
const pages = [
  ["/admin", "Overview", LayoutDashboard],
  ["/admin/users", "Users", Users],
  ["/admin/analytics", "Platform analytics", ChartNoAxesColumn],
  ["/admin/ai-analytics", "AI Usage", Cpu],
  ["/admin/system", "System Health", Activity],
  ["/admin/audit-logs", "Security & Audit Logs", ScrollText],
];
export default function AdminLayout() {
  const path = useLocation().pathname.replace(/\/+$/, "").toLowerCase();
  const [, title] = pages.find(([url]) => url === path);
  const [compact, setCompact] = useState(() => sessionStorage.getItem("adminCompact") === "true");
  const { user, logout } = useAuth();
  const { clearConversations } = useConversations();
  const { notify } = useToast();
  async function signOut() {
    try { await logout(); }
    catch { notify({ title: "Server sign-out could not be confirmed", tone: "error" }); }
    finally { clearConversations(); }
  }
  return <div className={"admin-shell" + (compact ? " compact" : "")}>
    <aside>
      <BrandLogo linkTo="/admin" />
      <nav aria-label="Administration">
        {pages.map(([url, label, Icon]) => <NavLink end key={url} to={url} title={label} aria-label={label}>
          <Icon size={18} /><span>{label}</span>
        </NavLink>)}
      </nav>
      <Link to="/chat" title="Return to Workspace" aria-label="Return to Workspace">
        <ArrowLeft size={17} /><span>Return to Workspace</span>
      </Link>
    </aside>
    <main>
      <header>
        <button aria-label="Toggle sidebar" aria-expanded={!compact} onClick={() => {
          setCompact(!compact);
          sessionStorage.setItem("adminCompact", String(!compact));
        }}><PanelLeft size={18} /></button>
        <strong>Administration</strong>
        <ThemeToggle />
        <ProfileMenu administration user={user} onLogout={signOut} />
      </header>
      <div className="admin-body">
        <h1>{title}</h1>
        {path === "/admin/audit-logs" ?
          <Suspense fallback={<p role="status">Loading security records…</p>}><Security /></Suspense> :
          path === "/admin/system" ?
          <Suspense fallback={<p role="status">Loading system health…</p>}><SystemHealth /></Suspense> :
          path === "/admin/ai-analytics" ?
          <Suspense fallback={<p role="status">Loading AI usage…</p>}><AIUsage /></Suspense> :
          path === "/admin/users" ?
          <Suspense fallback={<p role="status">Loading accounts…</p>}><Directory /></Suspense> :
          path === "/admin" || path === "/admin/analytics" ? <Deferred inline><Analytics detailed={path !== "/admin"} /></Deferred> : <p>This module is not available yet.</p>}
      </div>
    </main>
  </div>;
}
