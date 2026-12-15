import React, { lazy, Suspense, useEffect, useState } from "react";
import {
  Link,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { Menu, X, ArrowUpRight } from "lucide-react";
import { Brand, BotLink, telegram } from "./components/Common";
import { useReports } from "./data";
import Home from "./pages/Home";
const Reports = lazy(() => import("./pages/Reports"));
const links = [
  ["Home", "/"],
  ["How it works", "/#workflow"],
  ["About", "/#about"],
  ["Reports", "/reports"],
];
export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const feed = useReports();
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    setMenu(false);
    const anchor = document.getElementById(location.hash.slice(1));
    if (anchor) anchor.scrollIntoView();
    else window.scrollTo(0, 0);
    document.title = location.pathname.startsWith("/reports")
      ? "Community Reports · TerraSift"
      : "TerraSift · Community waste reporting";
  }, [location.pathname, location.hash]);
  const github = import.meta.env.VITE_GITHUB_URL;
  return (
    <>
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main").focus();
        }}
      >
        Skip to content
      </a>
      <header className="mast">
        <div className="wrap navrow">
          <Brand />
          <nav
            id="topnav"
            aria-label="Main navigation"
            className={menu ? "open" : ""}
          >
            {links.map(([title, path]) => (
              <Link
                key={path}
                to={path}
                aria-current={
                  location.pathname + location.hash === path
                    ? "page"
                    : undefined
                }
                className={
                  location.pathname + location.hash === path ? "active" : ""
                }
                onClick={() => setMenu(false)}
              >
                {title}
              </Link>
            ))}
          </nav>
          <div className="nav-actions">
            <BotLink />
            <button
              className="menu-toggle icon-button"
              onClick={() => setMenu(!menu)}
              aria-expanded={menu}
              aria-controls="topnav"
              aria-label="Navigation menu"
            >
              {menu ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <main id="main" tabIndex="-1">
        <Suspense
          fallback={<div className="wrap section">Opening reports…</div>}
        >
          <Routes>
            <Route
              path="/"
              element={
                <Home
                  feed={feed}
                  onSelect={(id) => navigate("/reports?report=" + id)}
                />
              }
            />
            <Route path="/reports" element={<Reports feed={feed} />} />
            <Route
              path="*"
              element={
                <section className="wrap section">
                  <h1>Page unavailable</h1>
                  <Link to="/">Return home</Link>
                </section>
              }
            />
          </Routes>
        </Suspense>
      </main>
      <footer>
        <div className="wrap footrow">
          <div>
            <Brand />
            <p>Community waste reporting, powered by AWS.</p>
          </div>
          <div className="footlinks">
            <Link to="/#about">About</Link>
            <Link to="/reports">Reports</Link>
            {telegram && (
              <a href={telegram} target="_blank" rel="noreferrer">
                Telegram <ArrowUpRight size={14} />
              </a>
            )}
            {github && (
              <a href={github}>
                GitHub <ArrowUpRight size={14} />
              </a>
            )}
          </div>
        </div>
        <div className="wrap credit">
          © {new Date().getFullYear()} TerraSift{" "}
          <span>Suraj Pednekar · AWS Batch 2</span>
        </div>
      </footer>
    </>
  );
}
