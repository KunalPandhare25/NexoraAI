import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import api from "../../services/api.js";

// Stop pending downloads when the protected route goes away.
export default function useAdminCsv() {
  const authorize = useOutletContext();
  const pending = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => pending.current?.abort(), []);

  async function download(path, params, fallback, success) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    setError("");
    try {
      const { data, headers } = await api.get(path + "/export.csv", {
        params, responseType: "blob", timeout: 30000, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!data.size || !/^text\/csv\b/i.test(data.type)) throw Error();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(data);
      link.download = headers["content-disposition"]?.match(/filename="?(nexora-[\w.-]+\.csv)"?(?:;|$)/i)?.[1] || fallback;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      success?.();
    } catch (err) {
      if (controller.signal.aborted) return;
      const status = err.response?.status;
      if ([401,403].includes(status)) authorize(status);
      else setError(status === 422 ? "Narrow the filters to export fewer records." : "CSV export failed. Try again.");
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }
  return { saving, error, download };
}
