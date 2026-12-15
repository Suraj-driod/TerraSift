import React from "react";
import { Link } from "react-router-dom";
import {
  Send,
  Radio,
  Layers3,
  CircleDot,
  Users,
  Timer,
  CircleCheck,
  TrendingUp,
  RotateCw,
  ArrowUpRight,
  AlertCircle,
} from "lucide-react";
import { statuses, date, time } from "../data";

const username = import.meta.env.VITE_TELEGRAM_BOT_USERNAME;
export const telegram = /^[a-z\d_]{5,32}$/i.test(username || "")
  ? "https://t.me/" + username
  : null;
export function BotLink({ children = "Report waste", secondary = false }) {
  return telegram ? (
    <a
      className={"button " + (secondary ? "light" : "primary")}
      href={telegram}
      target="_blank"
      rel="noreferrer"
    >
      <Send size={16} />
      {children}
    </a>
  ) : (
    <span className="button disabled">Bot link unavailable</span>
  );
}
export function Brand() {
  return (
    <Link to="/" className="brand" aria-label="TerraSift home">
      <img src={import.meta.env.BASE_URL + "favicon.svg"} alt="" />
      TerraSift
    </Link>
  );
}
export function Connection({ feed }) {
  const live = feed.data && !feed.error;
  return (
    <span className={"connection " + (live ? "live" : "")}>
      <i />
      {live ? "Live data" : feed.busy ? "Connecting" : "Offline"}
    </span>
  );
}
export function Update({ feed }) {
  return (
    <div className="update">
      <Connection feed={feed} />
      {feed.data && (
        <span>
          Updated {date(feed.data.asOf)} · {time(feed.data.asOf)}
        </span>
      )}
      <button
        className="icon-button"
        onClick={feed.refresh}
        disabled={feed.busy}
        aria-label="Refresh reports"
      >
        <RotateCw size={15} />
      </button>
    </div>
  );
}
export function ErrorNote({ feed }) {
  return (
    feed.error && (
      <div className="error-note" role="status">
        <AlertCircle size={18} />
        <span>
          {feed.error} {feed.data && "Showing the last successful update."}
        </span>
        <button onClick={feed.refresh} disabled={feed.busy}>
          Retry
        </button>
      </div>
    )
  );
}
export function Metrics({ feed, all = false }) {
  const stats = feed.data?.stats;
  const metrics = [
    ["Total reports", stats?.total, Layers3],
    ["Open", stats?.byStatus.open, CircleDot],
    ...(all ? [["Assigned", stats?.byStatus.assigned, Users]] : []),
    ["In progress", stats?.byStatus.in_progress, Timer],
    ["Resolved", stats?.byStatus.resolved, CircleCheck],
    ["Resolution rate", stats && stats.resolutionRate + "%", TrendingUp],
  ];
  return (
    <div className={"metrics " + (all ? "six" : "")}>
      {metrics.map(([label, value, Icon]) => (
        <div className="metric" key={label}>
          <div>
            <Icon size={16} />
            <span>{label}</span>
          </div>
          <strong className={feed.busy && !stats ? "pulse" : ""}>
            {value ?? "—"}
          </strong>
        </div>
      ))}
    </div>
  );
}
export function Status({ value }) {
  return (
    <span className={"status " + value}>
      <i />
      {statuses[value]}
    </span>
  );
}
export function ReportTable({
  reports,
  onSelect,
  empty = "No submitted reports yet.",
}) {
  if (!reports.length)
    return (
      <div className="empty">
        <Radio />
        {empty}
      </div>
    );
  return (
    <div
      className="table-scroll"
      role="region"
      aria-label="Reports table"
      tabIndex={0}
    >
      <table>
        <thead>
          <tr>
            {[
              "Report ID",
              "Waste type",
              "Priority",
              "Reported (IST)",
              "Status",
              "Details",
            ].map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {reports.map((r) => (
            <tr key={r.id}>
              <td className="report-id">{r.id}</td>
              <td>{r.wasteType}</td>
              <td>
                <span className={"priority p-" + r.priority.toLowerCase()}>
                  {r.priority}
                </span>
              </td>
              <td>
                {date(r.createdAt)}
                <small>{time(r.createdAt)}</small>
              </td>
              <td>
                <Status value={r.status} />
              </td>
              <td>
                <button
                  className="icon-button"
                  aria-label={"View " + r.id}
                  onClick={() => onSelect(r.id)}
                >
                  <ArrowUpRight size={17} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
