import { useEffect, useState } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import useAuth from "../hooks/useAuth.js";
import api from "../services/api.js";

export default function AdminRoute() {
  const { user } = useAuth();
  const { key } = useLocation();
  return <Verify key={user.id + key} />;
}

function Verify() {
  const [status, setStatus] = useState(0);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.get("/admin/me", { signal }).then(({ data }) => {
      if (!signal.aborted) setStatus(data.data.role === "admin" ? 200 : 403);
    }).catch(error => {
      if (!signal.aborted) setStatus(error.response?.status || 503);
    });
    return () => controller.abort();
  }, [attempt]);
  if (status === 200) return <Outlet context={setStatus} />;
  if (status === 401) return <Navigate replace to="/login" />;
  return <main className="route-loading">
    {!status ? <span role="status">Checking administrator access…</span> : <>
      <h1>{status === 403 ? "Access denied" : "Could not verify administrator access"}</h1>
      {status !== 403 && <button onClick={() => { setStatus(0); retry(n => n + 1); }}>Try again</button>}
      <Link to="/chat">Return to Workspace</Link>
    </>}
  </main>;
}
