import { Navigate, Outlet, useLocation } from "react-router-dom";
import LoadingSpinner from "../components/common/LoadingSpinner.jsx";
import useAuth from "../hooks/useAuth.js";

const ProtectedRoute = () => {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="route-loading">
        <LoadingSpinner label="Restoring your session" />
        <span>Opening your space…</span>
      </div>
    );
  }

  return isAuthenticated ? (
    <Outlet />
  ) : (
    <Navigate replace state={{ from: location }} to="/login" />
  );
};

export default ProtectedRoute;
