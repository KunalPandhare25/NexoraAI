import { Navigate, Outlet } from "react-router-dom";
import LoadingSpinner from "../components/common/LoadingSpinner.jsx";
import useAuth from "../hooks/useAuth.js";

const GuestRoute = () => {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div className="route-loading">
        <LoadingSpinner label="Restoring your session" />
        <span>Preparing your space…</span>
      </div>
    );
  }

  return isAuthenticated ? <Navigate replace to="/chat" /> : <Outlet />;
};

export default GuestRoute;
