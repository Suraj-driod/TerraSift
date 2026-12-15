import { useEffect, useState, useCallback, useRef } from "react";

const api = import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, "");
export const statuses = {
  open: "Open",
  assigned: "Assigned",
  in_progress: "In progress",
  resolved: "Resolved",
};
const dateFormat = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});
const timeFormat = new Intl.DateTimeFormat("en-IN", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});
export const date = (value) => dateFormat.format(new Date(value));
export const time = (value) => timeFormat.format(new Date(value)) + " IST";
export const localDay = (value) =>
  new Date(Date.parse(value) + 19800000).toISOString().slice(0, 10);

async function getPage(page, revision, signal) {
  const params = new URLSearchParams({ page, pageSize: 100 });
  if (revision) params.set("revision", revision);
  const result = await fetch(api + "/reports?" + params, { signal });
  if (result.status === 409)
    throw Object.assign(new Error("Reports changed during refresh."), {
      retry: true,
    });
  if (!result.ok)
    throw new Error(
      "The reports API is unavailable. Try refreshing in a moment.",
    );
  const data = await result.json();
  if (
    !Array.isArray(data.reports) ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    data.page !== page ||
    data.pageSize !== 100 ||
    !data.revision ||
    !Number.isFinite(Date.parse(data.asOf))
  )
    throw new Error("The API returned an incomplete report list.");
  for (const row of data.reports) {
    if (
      !row ||
      !Object.hasOwn(statuses, row.status) ||
      typeof row.id !== "string" ||
      !Number.isFinite(Date.parse(row.createdAt)) ||
      (row.updatedAt !== null && !Number.isFinite(Date.parse(row.updatedAt))) ||
      !Array.isArray(row.history) ||
      !row.history.every(
        (event) =>
          event &&
          Object.hasOwn(statuses, event.status) &&
          Number.isFinite(Date.parse(event.at)),
      ) ||
      typeof row.wasteType !== "string" ||
      typeof row.priority !== "string"
    )
      throw new Error("The API returned an invalid report.");
  }
  return data;
}

async function fetchReports(signal) {
  if (!api)
    throw new Error(
      "The public API URL is missing. Set VITE_API_BASE_URL and rebuild the site.",
    );
  const first = await getPage(1, null, signal);
  const stats = first.stats;
  const countsMatch = (counts) =>
    counts &&
    typeof counts === "object" &&
    !Array.isArray(counts) &&
    Object.values(counts).every((n) => Number.isSafeInteger(n) && n >= 0) &&
    Object.values(counts).reduce((sum, n) => sum + n, 0) === first.total;
  if (
    stats?.total !== first.total ||
    !countsMatch(stats.byStatus) ||
    !Object.keys(statuses).every((key) => Object.hasOwn(stats.byStatus, key)) ||
    !countsMatch(stats.byCategory) ||
    !countsMatch(stats.byDay) ||
    !Number.isFinite(stats.resolutionRate) ||
    stats.resolutionRate < 0 ||
    stats.resolutionRate > 100
  )
    throw new Error("The report summary is incomplete.");
  const reports = [...first.reports];
  for (let page = 2; page <= Math.ceil(first.total / 100); page++) {
    const next = await getPage(page, first.revision, signal);
    reports.push(...next.reports);
  }
  if (
    reports.length !== first.total ||
    new Set(reports.map((row) => row.id)).size !== first.total
  )
    throw new Error("The report list changed. Refresh to try again.");
  return { reports, stats: first.stats, asOf: first.asOf };
}

export function useReports() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const request = useRef(null);
  const refresh = useCallback(async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(30000),
      ]);
      let result;
      try {
        result = await fetchReports(signal);
      } catch (err) {
        if (!err.retry) throw err;
        result = await fetchReports(signal);
      }
      if (!controller.signal.aborted) {
        setData(result);
        setError("");
      }
    } catch (err) {
      if (!controller.signal.aborted)
        setError(
          err.name === "TypeError"
            ? "Could not reach the reports API. Check your connection and refresh."
            : err.message,
        );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }, []);
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    visible();
    const timer = setInterval(visible, 60000);
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      request.current?.abort();
      request.current = null;
    };
  }, [refresh]);
  return { data, error, busy, refresh };
}
