import axios from "axios";

export const API_REQUEST_TIMEOUT_MS = 65_000;
const baseURL = (import.meta.env?.VITE_API_URL || "http://localhost:5000/api")
  .trim()
  .replace(/\/+$/, "");

const api = axios.create({
  baseURL,
  timeout: API_REQUEST_TIMEOUT_MS,
  withCredentials: true,
  headers: { Accept: "application/json" },
});

let accessToken = null;
let csrfToken = null;
let refreshPromise = null;
let restorePromise = null;

const authEndpoint = /^\/auth\/(?:login|register|refresh|logout|csrf)(?:$|[?#])/;

export const setTokens = (tokens) => {
  accessToken = tokens.accessToken;
  csrfToken = tokens.csrfToken;
};

export const setCsrfToken = (token) => {
  csrfToken = token;
};

export const clearTokens = () => {
  accessToken = null;
  csrfToken = null;
};

const notifyUnauthorized = () => {
  window.dispatchEvent(new Event("nexora:unauthorized"));
};

const waitForRequest = (promise, signal) => {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new axios.CanceledError());

  return new Promise((resolve, reject) => {
    const handleAbort = () => reject(new axios.CanceledError());
    signal.addEventListener("abort", handleAbort, { once: true });
    promise.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", handleAbort);
    });
  });
};

function chatTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export const postEventStream = async (
  path,
  payload,
  { signal, timeout = API_REQUEST_TIMEOUT_MS } = {},
) => {
  const controller = new AbortController();
  let timedOut = false;
  const abortFromCaller = () => controller.abort(signal.reason);

  if (signal?.aborted) throw new axios.CanceledError();
  signal?.addEventListener("abort", abortFromCaller, { once: true });

  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException("The AI stream timed out.", "TimeoutError"));
  }, timeout);

  const cleanup = () => {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener("abort", abortFromCaller);
  };

  const send = async (retried = false) => {
    const headers = {
      Accept: "text/event-stream",
      "X-Time-Zone": chatTimeZone(),
      ...(payload instanceof FormData ? {} : { "Content-Type": "application/json" }),
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    if (csrfToken) headers["X-CSRF-Token"] = csrfToken;

    let response;
    try {
      response = await fetch(`${baseURL}${path}`, {
        method: "POST",
        credentials: "include",
        headers,
        body: payload instanceof FormData ? payload : JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut) {
        throw Object.assign(new Error("The AI stream timed out."), {
          code: "ECONNABORTED",
        });
      }
      if (signal?.aborted) throw new axios.CanceledError();
      throw error;
    }

    if (response.status === 401 && accessToken && !retried) {
      if (!refreshPromise) {
        refreshPromise = api
          .post("/auth/refresh", undefined, { _skipAuthRefresh: true })
          .then(({ data }) => setTokens(data.data))
          .catch((refreshError) => {
            clearTokens();
            notifyUnauthorized();
            throw refreshError;
          })
          .finally(() => {
            refreshPromise = null;
          });
      }

      try {
        await waitForRequest(refreshPromise, controller.signal);
      } catch (error) {
        if (signal?.aborted) throw new axios.CanceledError();
        if (timedOut) {
          throw Object.assign(new Error("The AI stream timed out."), {
            code: "ECONNABORTED",
          });
        }
        throw Object.assign(
          new Error("Your session could not be refreshed. Please sign in again."),
          {
            response: {
              status: 401,
              data: { message: "Your session has expired." },
            },
            cause: error,
          },
        );
      }
      return send(true);
    }

    if (!response.ok) {
      let data = {};
      try {
        data = await response.json();
      } catch {
        data = {};
      }
      throw Object.assign(
        new Error(data.message || "The AI request could not be completed."),
        { response: { status: response.status, data } },
      );
    }

    if (!response.headers.get("content-type")?.includes("text/event-stream")) {
      throw Object.assign(new Error("The AI stream response was invalid."), {
        code: "AI_INVALID_STREAM",
      });
    }

    return response;
  };

  try {
    const response = await send();
    return {
      body: response.body,
      cleanup,
      timedOut: () => timedOut,
    };
  } catch (error) {
    cleanup();
    throw error;
  }
};

api.interceptors.request.use((config) => {
  config.headers = config.headers || {};
  if (config.method === "post" && (config.url.startsWith("/ai/") || /^\/conversations\/[^/]+\/insights$/.test(config.url))) {
    config.headers["X-Time-Zone"] = chatTimeZone();
  }

  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }

  if (csrfToken && !["get", "head", "options"].includes(config.method)) {
    config.headers["X-CSRF-Token"] = csrfToken;
  }

  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const request = error.config;
    const isAuthRoute = request?.url && authEndpoint.test(request.url);

    if (
      error.response?.status !== 401 ||
      !request ||
      request._skipAuthRefresh ||
      isAuthRoute ||
      !accessToken
    ) {
      return Promise.reject(error);
    }

    if (request._authRetry) {
      clearTokens();
      notifyUnauthorized();
      return Promise.reject(error);
    }

    request._authRetry = true;

    if (!refreshPromise) {
      refreshPromise = api
        .post("/auth/refresh", undefined, { _skipAuthRefresh: true })
        .then(({ data }) => {
          setTokens(data.data);
        })
        .catch((refreshError) => {
          clearTokens();
          notifyUnauthorized();
          throw refreshError;
        })
        .finally(() => {
          refreshPromise = null;
        });
    }

    try {
      await waitForRequest(refreshPromise, request.signal);
      return api(request);
    } catch {
      return Promise.reject(error);
    }
  },
);

export const restoreSession = () => {
  if (!restorePromise) {
    restorePromise = (async () => {
      const { data: csrfResponse } = await api.get("/auth/csrf");
      setCsrfToken(csrfResponse.data.csrfToken);

      const { data: refreshResponse } = await api.post(
        "/auth/refresh",
        undefined,
        { _skipAuthRefresh: true },
      );
      setTokens(refreshResponse.data);

      const { data: profileResponse } = await api.get("/auth/me");
      return profileResponse.data.user;
    })()
      .catch((error) => {
        clearTokens();
        throw error;
      })
      .finally(() => {
        restorePromise = null;
      });
  }

  return restorePromise;
};

export const authApi = {
  async register(payload) {
    const { data } = await api.post("/auth/register", payload);
    return data.data.user;
  },

  async login(payload) {
    const { data } = await api.post("/auth/login", payload);
    setTokens(data.data);
    return data.data;
  },

  async getCsrfToken() {
    const { data } = await api.get("/auth/csrf");
    setCsrfToken(data.data.csrfToken);
    return data.data.csrfToken;
  },

  async refresh() {
    const { data } = await api.post("/auth/refresh", undefined, {
      _skipAuthRefresh: true,
    });
    setTokens(data.data);
    return data.data;
  },

  async logout() {
    await api.post("/auth/logout");
  },

  async me() {
    const { data } = await api.get("/auth/me");
    return data.data.user;
  },
};

export const getApiErrorMessage = (error, fallback) =>
  error.response?.data?.message || fallback;

export default api;
