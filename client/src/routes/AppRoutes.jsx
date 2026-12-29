import AdminRoute from "./AdminRoute.jsx";
import Deferred from "../components/common/Deferred.jsx";
import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import AuthLayout from "../components/auth/AuthLayout.jsx";
import NotFoundPage from "../pages/NotFoundPage.jsx";
import GuestRoute from "./GuestRoute.jsx";
import ProtectedRoute from "./ProtectedRoute.jsx";

const SavedPage = lazy(() => import("../pages/SavedPage.jsx"));
const DashboardPage = lazy(() => import("../pages/DashboardPage.jsx"));
const LoginPage = lazy(() => import("../pages/LoginPage.jsx"));
const RegisterPage = lazy(() => import("../pages/RegisterPage.jsx"));
const SettingsPage = lazy(() => import("../pages/SettingsPage.jsx"));
const ProjectPage = lazy(() => import("../pages/ProjectPage.jsx"));
const AdminLayout = lazy(() => import("../pages/admin/AdminLayout.jsx"));

const AppRoutes = () => (
  <Routes>
    <Route element={<Navigate replace to="/chat" />} path="/" />
    <Route element={<GuestRoute />}>
      <Route element={<AuthLayout />}>
        <Route element={<Deferred><LoginPage /></Deferred>} path="/login" />
        <Route element={<Deferred><RegisterPage /></Deferred>} path="/register" />
      </Route>
    </Route>
    <Route element={<Deferred><DashboardPage /></Deferred>} path="/chat" />
    <Route element={<Deferred><SavedPage temporary /></Deferred>} path="/saved/temporary" />
    <Route element={<ProtectedRoute />}>
      <Route element={<AdminRoute />}>
        {["", "/users", "/analytics", "/ai-analytics", "/system", "/audit-logs"].map(path => (
          <Route key={path} path={"/admin" + path} element={
            <Deferred>
              <AdminLayout />
            </Deferred>
          } />
        ))}
      </Route>
      <Route path="/projects/:projectId" element={
        <Deferred><ProjectPage /></Deferred>
      } />
      <Route element={<Deferred><SavedPage /></Deferred>} path="/saved" />
      <Route element={<Deferred><SettingsPage /></Deferred>} path="/settings" />
    </Route>
    <Route element={<NotFoundPage />} path="*" />
  </Routes>
);

export default AppRoutes;
