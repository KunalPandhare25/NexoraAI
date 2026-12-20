import { Navigate, Route, Routes } from "react-router-dom";
import AuthLayout from "../components/auth/AuthLayout.jsx";
import DashboardPage from "../pages/DashboardPage.jsx";
import LoginPage from "../pages/LoginPage.jsx";
import NotFoundPage from "../pages/NotFoundPage.jsx";
import RegisterPage from "../pages/RegisterPage.jsx";
import SettingsPage from "../pages/SettingsPage.jsx";
import GuestRoute from "./GuestRoute.jsx";
import ProtectedRoute from "./ProtectedRoute.jsx";

const AppRoutes = () => (
  <Routes>
    <Route element={<Navigate replace to="/chat" />} path="/" />
    <Route element={<GuestRoute />}>
      <Route element={<AuthLayout />}>
        <Route element={<LoginPage />} path="/login" />
        <Route element={<RegisterPage />} path="/register" />
      </Route>
    </Route>
    <Route element={<DashboardPage />} path="/chat" />
    <Route element={<ProtectedRoute />}>
      <Route element={<SettingsPage />} path="/settings" />
    </Route>
    <Route element={<NotFoundPage />} path="*" />
  </Routes>
);

export default AppRoutes;
