import { createContext, useCallback, useEffect, useMemo, useState } from "react";
import {
  authApi,
  clearTokens,
  getApiErrorMessage,
  restoreSession,
} from "../services/api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState("loading");

  useEffect(() => {
    let active = true;

    const handleUnauthorized = () => {
      clearTokens();
      setUser(null);
      setStatus("unauthenticated");
    };

    window.addEventListener("nexora:unauthorized", handleUnauthorized);
    restoreSession()
      .then((profile) => {
        if (active) {
          setUser(profile);
          setStatus("authenticated");
        }
      })
      .catch(() => {
        if (active) {
          setUser(null);
          setStatus("unauthenticated");
        }
      });

    return () => {
      active = false;
      window.removeEventListener("nexora:unauthorized", handleUnauthorized);
    };
  }, []);

  const login = useCallback(async (credentials) => {
    const session = await authApi.login(credentials);
    setUser(session.user);
    setStatus("authenticated");
    return session.user;
  }, []);

  const register = useCallback(async (details) => {
    await authApi.register(details);
    try {
      return await login({ email: details.email, password: details.password });
    } catch {
      throw new Error(
        "Your account was created, but automatic sign-in failed. Please sign in.",
      );
    }
  }, [login]);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      clearTokens();
      setUser(null);
      setStatus("unauthenticated");
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      status,
      isAuthenticated: status === "authenticated" && Boolean(user),
      loading: status === "loading",
      login,
      register,
      logout,
      getErrorMessage: (error, fallback) => getApiErrorMessage(error, fallback),
    }),
    [user, status, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default AuthContext;
