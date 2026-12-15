import React from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Camera,
  ScanLine,
  Send,
  ListChecks,
  MapPin,
  Plus,
  Leaf,
  ArrowUpRight,
  Cloud,
  Database,
  Box,
  AudioLines,
  Network,
  Atom,
} from "lucide-react";
import {
  BotLink,
  Metrics,
  Update,
  ErrorNote,
  ReportTable,
} from "../components/Common";
const steps = [
  [
    Camera,
    "Capture & report",
    "Send a photo or describe the waste in a Telegram message.",
  ],
  [
    ScanLine,
    "Identify the waste",
    "Rekognition analyses the photo. Application rules estimate its category and priority.",
  ],
  [
    Send,
    "Dispatch the team",
    "Share a location or skip it. The maintenance group receives a report card.",
  ],
  [
    ListChecks,
    "Track the cleanup",
    "Follow your report as the team updates its status and Telegram sends you progress notifications.",
  ],
];
const stack = [
  [Send, "Telegram Bot API", "Collects reports and delivers updates."],
  [Cloud, "AWS Lambda", "Runs the webhook, worker and public API."],
  [Network, "API Gateway", "Routes Telegram and website requests."],
  [ScanLine, "Amazon Rekognition", "Identifies visual labels in waste photos."],
  [Box, "Amazon S3", "Stores submitted photographs privately."],
  [Database, "Amazon DynamoDB", "Saves reports and their status history."],
  [AudioLines, "Amazon Polly", "Reads report updates aloud on request."],
  [Atom, "React", "Displays public reports and analytics."],
];
const faqs = [
  [
    "Can I report waste without a photo?",
    "Yes. Send the bot a description, then share a map pin, type a landmark or skip the location step to finish your report.",
  ],
  [
    "What information is visible here?",
    "The dashboard shows report IDs, waste categories, priority, dates and cleanup progress. Photos, names, messages and precise locations stay private.",
  ],
  [
    "How do I follow my report?",
    "Open the bot and use /myreports or /status with your report ID. You also receive a Telegram message when maintenance updates the status.",
  ],
  [
    "How often do the numbers update?",
    "The website checks once a minute while the tab is visible. The public API can reuse a reading for 15 seconds. Use the refresh button to check sooner.",
  ],
];
export default function Home({ feed, onSelect }) {
  const latest = feed.data?.reports[0];
  return (
    <>
      <section className="wrap hero">
        <div className="hero-copy">
          <div className="kicker">
            <span className="kicker-line" />
            Community waste reporting
          </div>
          <h1>
            Cleaner streets
            <br />
            <em>start with you.</em>
          </h1>
          <p>
            Spot waste in your neighbourhood? Report it on Telegram. TerraSift
            identifies the waste, alerts maintenance teams and lets you follow
            the cleanup.
          </p>
          <div className="actions">
            <BotLink>Report on Telegram</BotLink>
            <Link className="button outline" to="/reports">
              Explore reports <ArrowRight size={16} />
            </Link>
          </div>
        </div>
        <figure className="hero-art">
          <img
            fetchPriority="high"
            width="1448"
            height="1086"
            src={import.meta.env.BASE_URL + "images/neighbourhood.jpg"}
            alt="Illustration of a tree-lined neighbourhood with report pins over a pedestrian street."
          />
          {latest && (
            <button className="art-caption" onClick={() => onSelect(latest.id)}>
              <span className="caption-icon">
                <MapPin size={19} />
              </span>
              <span>
                <small>Latest community report</small>
                <b>
                  {latest.wasteType} <span>· {latest.id}</span>
                </b>
              </span>
              <ArrowUpRight size={16} />
            </button>
          )}
        </figure>
      </section>
      <section className="impact">
        <div className="wrap">
          <div className="section-head">
            <h2>Community impact</h2>
            <Update feed={feed} />
          </div>
          <ErrorNote feed={feed} />
          <Metrics feed={feed} />
        </div>
      </section>
      <section className="wrap section" id="workflow">
        <div className="kicker">
          <span className="kicker-line" />
          How it works
        </div>
        <h2>From a report to a cleaner street.</h2>
        <div className="steps">
          {steps.map(([Icon, title, body], i) => (
            <article key={title}>
              <div className="step-top">
                <span>
                  <Icon size={23} />
                </span>
                <small>0{i + 1}</small>
              </div>
              <h3>{title}</h3>
              <p>{body}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="recent">
        <div className="wrap section">
          <div className="section-head">
            <div>
              <div className="kicker">
                <span className="kicker-line" />
                Public activity
              </div>
              <h2>Recent reports</h2>
            </div>
            <Link className="text-link" to="/reports">
              View all reports <ArrowRight size={16} />
            </Link>
          </div>
          {feed.data ? (
            <ReportTable
              reports={feed.data.reports.slice(0, 5)}
              onSelect={onSelect}
            />
          ) : (
            <div className="empty">
              {feed.busy
                ? "Loading reports…"
                : "Reports are currently unavailable."}
            </div>
          )}
        </div>
      </section>
      <section className="wrap section about" id="about">
        <div>
          <div className="kicker">
            <Leaf size={15} /> About TerraSift
          </div>
          <h2>A direct line from neighbours to cleanup crews.</h2>
        </div>
        <div>
          <p>
            Overflowing bins and roadside dumping can go unnoticed when
            residents have no clear place to report them. TerraSift gives each
            issue a reference number and sends it to the people who can act.
          </p>
          <p>
            AWS processes each submission, keeps the original photo private and
            records the team’s updates. The public dashboard lets anyone see
            what has been reported and resolved.
          </p>
        </div>
      </section>
      <section className="tech">
        <div className="wrap section">
          <h2>The technology behind TerraSift</h2>
          <div className="stack">
            {stack.map(([Icon, title, body]) => (
              <article key={title}>
                <Icon size={20} />
                <div>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="wrap section faq">
        <h2>Frequently asked questions</h2>
        <div>
          {faqs.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <Plus size={18} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
