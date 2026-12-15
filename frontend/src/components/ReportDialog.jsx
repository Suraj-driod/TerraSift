import React, { useEffect, useRef } from "react";
import { X, MapPin, Clock3 } from "lucide-react";
import { Status } from "./Common";
import { statuses, date, time } from "../data";
const stamp = (at) => date(at) + " · " + time(at);
export default function ReportDialog({ id, feed, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    const focused = document.activeElement;
    dialog.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = prev;
      focused?.focus();
    };
  }, []);
  const r = feed.data?.reports.find((row) => row.id === id);
  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-labelledby="detail-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (
          e.target === ref.current &&
          e.clientX < ref.current.getBoundingClientRect().left
        )
          onClose();
      }}
    >
      <div className="drawer-top">
        <span className="kicker">
          <MapPin size={15} />
          Report details
        </span>
        <button
          className="icon-button"
          aria-label="Close details"
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </div>
      {r ? (
        <>
          <h2 id="detail-title">{r.id}</h2>
          <Status value={r.status} />
          <dl>
            {[
              ["Waste category", r.wasteType],
              ["Priority", r.priority],
              ["Reported", stamp(r.createdAt)],
              [
                "Last updated",
                r.updatedAt ? stamp(r.updatedAt) : "No update recorded",
              ],
            ].map(([key, val]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{val}</dd>
              </div>
            ))}
          </dl>
          <h3>
            <Clock3 size={18} />
            Cleanup timeline
          </h3>
          <ol className="timeline">
            <li>
              <b>Report submitted</b>
              <small>{stamp(r.createdAt)}</small>
            </li>
            {r.history.map((e, i) => (
              <li key={i}>
                <b>{statuses[e.status]}</b>
                <small>{stamp(e.at)}</small>
              </li>
            ))}
          </ol>
          {r.history.length === 0 && (
            <p className="muted">
              No status changes have been recorded in the timeline.
            </p>
          )}
        </>
      ) : (
        <h2 id="detail-title">
          {!/^(?:TS-\d{1,20}|WTA-[A-Z0-9]{6,12})$/.test(id)
            ? "Invalid report ID"
            : feed.data
              ? "Report not found"
              : feed.error
                ? "Report unavailable"
                : "Loading report…"}
        </h2>
      )}
    </dialog>
  );
}
