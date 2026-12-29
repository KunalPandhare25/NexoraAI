import { Router } from "express";
import { columns } from "../models/SystemMetrics.js";
import { monitor } from "../services/monitoring/system.js";

function cell(value) {
  const text = String(value ?? "").replace(/[\r\n\t]/g, " ");
  const escape = /^[\s\p{C}]*[=+@\-＝＋＠－]/u.test(text) ? "'" : "";
  return '"' + escape + text.replaceAll('"', '""') + '"';
}

export function systemCsv(rows) {
  return "\uFEFF" + [["UTC", ...columns], ...rows.map(row => [
    row.time?.toISOString(), ...columns.map(key => row[key]),
  ])].map(row => row.map(cell).join(",")).join("\r\n");
}

export function systemRouter(service = monitor) {
  const router = Router();
  const invalid = res => res.status(400).json({ status: "error", message: "Invalid monitoring filters." });
  router.get("/health", (req, res) => {
    if (Object.keys(req.query).length) return invalid(res);
    res.json({ status: "success", data: service.health() });
  });
  for (const kind of ["metrics", "incidents", "export.csv"]) router.get("/" + kind, async (req, res) => {
    const exporting = kind === "export.csv";
    const { hours = "1", page = "1" } = req.query;
    if (Object.keys(req.query).some(k => k !== "hours" && (exporting || k !== "page")) ||
        !["1", "6", "24", "168"].includes(hours) || typeof page !== "string" ||
        !/^[1-9]\d{0,3}$/.test(page)) return invalid(res);
    const result = await service.history(kind, Number(hours), Number(page), exporting);
    if (!exporting) return res.json({ status: "success", data: result });
    if (result.hasMore) return res.status(422).json({ status: "error", message: "Choose a shorter history period." });
    res.attachment("nexora-system.csv").type("text/csv").send(systemCsv(result.rows));
  });
  return router;
}
