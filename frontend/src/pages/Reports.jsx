import React, { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Search,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  X,
  LayoutList,
} from "lucide-react";
import { Update, Metrics, ErrorNote, ReportTable } from "../components/Common";
import { statuses, localDay } from "../data";
import Charts from "../components/Charts";
import ReportDialog from "../components/ReportDialog";
const initial = {
  search: "",
  status: "",
  priority: "",
  category: "",
  from: "",
  to: "",
  sort: "newest",
};
const empty = [];
function Select({ label, field, filters, set, choices }) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={filters[field]}
        onChange={(e) => set(field, e.target.value)}
      >
        {choices.map(([v, k]) => (
          <option key={v} value={v}>
            {k}
          </option>
        ))}
      </select>
    </label>
  );
}
export default function Reports({ feed }) {
  const [filters, setFilters] = useState(initial);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [more, setMore] = useState(false);
  const [params, setParams] = useSearchParams();
  const selected = params.get("report");
  const rows = feed.data?.reports || empty;
  const set = (field, value) => {
    setFilters((f) => ({ ...f, [field]: value }));
    setPage(1);
  };
  const reset = () => {
    setFilters(initial);
    setPage(1);
  };
  const filtered = useMemo(() => {
    const term = filters.search.toLowerCase().trim();
    const result = rows.filter((r) => {
      const day = localDay(r.createdAt);
      return (
        (!term || (r.id + " " + r.wasteType).toLowerCase().includes(term)) &&
        (!filters.status || r.status === filters.status) &&
        (!filters.priority || r.priority === filters.priority) &&
        (!filters.category || r.wasteType === filters.category) &&
        (!filters.from || day >= filters.from) &&
        (!filters.to || day <= filters.to)
      );
    });
    return filters.sort === "oldest" ? result.reverse() : result;
  }, [rows, filters]);
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const current = Math.min(page, pages);
  const offset = (current - 1) * size;
  const categories = [...new Set(rows.map((r) => r.wasteType))].sort();
  const active = Object.keys(initial).some(
    (key) => filters[key] !== initial[key],
  );
  return (
    <div className="dashboard">
      <section className="dash-intro">
        <div className="wrap">
          <Link className="back" to="/">
            <ArrowLeft size={15} />
            Home
          </Link>
          <div className="section-head">
            <div>
              <div className="kicker">
                <span className="kicker-line" />
                Public dashboard
              </div>
              <h1>Community Reports</h1>
              <p>
                Monitor reported waste issues and track cleanup progress across
                the community.
              </p>
            </div>
            <Update feed={feed} />
          </div>
          <ErrorNote feed={feed} />
          <Metrics feed={feed} all />
        </div>
      </section>
      <section className="wrap register">
        <div className="section-head">
          <h2>Report register</h2>
          {feed.data && (
            <span className="count">
              <LayoutList size={15} />
              {rows.length} submitted
            </span>
          )}
        </div>
        <div className="filters">
          <label className="search">
            Search reports
            <span>
              <Search size={17} />
              <input
                placeholder="Report ID or waste type"
                value={filters.search}
                onChange={(e) => set("search", e.target.value)}
              />
            </span>
          </label>
          <Select
            label="Status"
            field="status"
            filters={filters}
            set={set}
            choices={[["", "All statuses"], ...Object.entries(statuses)]}
          />
          <Select
            label="Priority"
            field="priority"
            filters={filters}
            set={set}
            choices={[
              ["", "All priorities"],
              ...["High", "Medium", "Low", "Unspecified"].map((k) => [k, k]),
            ]}
          />
          <Select
            label="Sort"
            field="sort"
            filters={filters}
            set={set}
            choices={[
              ["newest", "Newest first"],
              ["oldest", "Oldest first"],
            ]}
          />
          <button
            className="button outline"
            onClick={() => setMore(!more)}
            aria-expanded={more}
          >
            <SlidersHorizontal size={16} />
            Filters
          </button>
        </div>
        {more && (
          <div className="filters extra">
            <Select
              label="Waste category"
              field="category"
              filters={filters}
              set={set}
              choices={[
                ["", "All categories"],
                ...categories.map((k) => [k, k]),
              ]}
            />
            <label>
              From (IST)
              <input
                type="date"
                value={filters.from}
                max={filters.to}
                onChange={(e) => set("from", e.target.value)}
              />
            </label>
            <label>
              To (IST)
              <input
                type="date"
                min={filters.from}
                value={filters.to}
                onChange={(e) => set("to", e.target.value)}
              />
            </label>
          </div>
        )}
        {active && (
          <button className="clear" onClick={reset}>
            <X size={14} />
            Clear all filters
          </button>
        )}
        {feed.data ? (
          <>
            <ReportTable
              reports={filtered.slice(offset, offset + size)}
              onSelect={(id) => setParams({ report: id })}
              empty={
                rows.length
                  ? "No reports match your filters."
                  : "No submitted reports yet."
              }
            />
            <div className="pager">
              <span>
                {filtered.length ? offset + 1 : 0}–
                {Math.min(offset + size, filtered.length)} of {filtered.length}{" "}
                reports
              </span>
              <label>
                Rows{" "}
                <select
                  value={size}
                  onChange={(e) => {
                    setSize(Number(e.target.value));
                    setPage(1);
                  }}
                >
                  {[10, 25, 50].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <button
                className="icon-button"
                aria-label="Previous page"
                disabled={current === 1}
                onClick={() => setPage(current - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <span>
                {current} / {pages}
              </span>
              <button
                className="icon-button"
                aria-label="Next page"
                disabled={current === pages}
                onClick={() => setPage(current + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </>
        ) : (
          <div className="empty" role="status">
            {feed.busy ? "Loading reports…" : "Report data is unavailable."}
          </div>
        )}
      </section>
      <section className="wrap analytics">
        <h2>Community analytics</h2>
        {feed.data ? (
          <Charts stats={feed.data.stats} />
        ) : (
          <p className="muted">Waiting for report data.</p>
        )}
      </section>
      {selected !== null && (
        <ReportDialog
          id={selected}
          feed={feed}
          onClose={() => setParams({}, { replace: true })}
        />
      )}
    </div>
  );
}
