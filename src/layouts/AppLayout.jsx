// The app shell from the Pane sample: wallpaper, floating glass sidebar, top-right action pill
// and the page area. The dynamic island is rendered once by <Toaster /> (main.jsx).
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { effectiveTheme, setAppearance, syncFromMember, useAppearance } from "../lib/appearance.js";
import { timeAgo } from "../lib/format.js";
import { useClients, useLookup, useMembers, useProjects, useWorkspaceActivity } from "../lib/queries.js";
import { Avatar, Logo } from "../components/ui.jsx";
import {
  BellIcon, BriefcaseIcon, CalendarIcon, ChartIcon, FolderIcon, HomeIcon, MoonIcon, PlusIcon, SearchIcon,
  SettingsIcon, SunIcon, TasksIcon, UsersIcon,
} from "../components/icons.jsx";

// Same seven items, same order as the sample.
export const NAV = [
  { to: "/", label: "Home", icon: HomeIcon, end: true },
  { to: "/tasks", label: "Tasks", icon: TasksIcon },
  { to: "/calendar", label: "Calendar", icon: CalendarIcon },
  { to: "/projects", label: "Projects", icon: FolderIcon },
  { to: "/insights", label: "Insights", icon: ChartIcon },
  { to: "/team", label: "Team", icon: UsersIcon },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
];

const isTyping = () => /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;

function Sidebar() {
  const { me } = useAuth();
  return (
    <nav className="sidebar glass" aria-label="Main">
      <Link to="/" className="logo" aria-label="Madre home"><Logo withWordmark={false} mono /></Link>
      {NAV.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} aria-label={label} className={({ isActive }) => `nav-btn ${isActive ? "active" : ""}`}>
          <Icon />
          <span className="tip">{label}</span>
        </NavLink>
      ))}
      <div className="spacer" />
      <Link to="/settings" aria-label="Your profile"><Avatar name={me?.name} src={me?.avatar_url} size={36} /></Link>
    </nav>
  );
}

const BELL_KEY = "madre-bell-seen";

function Actions({ onSearch }) {
  const { me } = useAuth();
  const navigate = useNavigate();
  const appearance = useAppearance();
  const dark = effectiveTheme(appearance) === "dark";
  const [open, setOpen] = useState(false);
  const activity = useWorkspaceActivity(15);
  const members = useLookup(useMembers());
  const [seen, setSeen] = useState(() => { try { return Number(localStorage.getItem(BELL_KEY)) || 0; } catch { return 0; } });
  const latest = activity.data?.[0] ? Date.parse(activity.data[0].created_at) : 0;
  const unread = latest > seen && activity.data?.some((a) => a.actor_id !== me.id && Date.parse(a.created_at) > seen);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  function toggleBell() {
    setOpen((o) => !o);
    const now = Date.now();
    setSeen(now);
    try { localStorage.setItem(BELL_KEY, String(now)); } catch {}
  }

  return (
    <div ref={ref}>
      <div className="actions glass">
        <button className="act-btn" data-act="search" title="Search (Ctrl K)" aria-label="Search" onClick={onSearch}><SearchIcon /></button>
        <button className="act-btn" data-act="new" title="New project" aria-label="New project" onClick={() => navigate("/projects?new=1")}><PlusIcon /></button>
        <button className="act-btn" data-act="theme" title="Toggle theme" aria-label="Toggle theme" onClick={() => setAppearance({ theme: dark ? "light" : "dark" }, me.id)}>
          {dark ? <SunIcon /> : <MoonIcon />}
        </button>
        <button className="act-btn" data-act="bell" title="Notifications" aria-label="Notifications" aria-expanded={open} onClick={toggleBell}>
          <BellIcon />{unread && <span className="dot" />}
        </button>
      </div>
      {open && (
        <div className="dropdown glass" role="dialog" aria-label="Notifications">
          <div className="flex justify-between px-2.5 py-2"><b>Notifications</b></div>
          {!activity.data?.length && <p className="px-2.5 py-3 text-muted">Nothing new yet.</p>}
          {activity.data?.map((a) => {
            const who = members.get(a.actor_id);
            return (
              <Link key={a.id} to={a.project_id ? `/projects/${a.project_id}` : "/"} onClick={() => setOpen(false)} className="nt">
                <Avatar name={who?.name ?? "Someone"} src={who?.avatar_url} size={24} />
                <div className="min-w-0">
                  <div><b>{who?.name?.split(" ")[0] ?? "Someone"}</b> {a.summary}</div>
                  <div className="when">{timeAgo(a.created_at)}</div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Ctrl K search: pages, projects and clients (tasks join in Phase 2). */
function Palette({ onClose }) {
  const navigate = useNavigate();
  const projects = useProjects();
  const clients = useClients();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef(null);
  useEffect(() => inputRef.current?.focus(), []);

  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    const match = (t) => !s || t.toLowerCase().includes(s);
    return [
      ...NAV.filter((n) => match(n.label)).map((n) => ({ group: "Pages", label: n.label, icon: n.icon, to: n.to })),
      ...(s ? (projects.data ?? []).filter((p) => match(p.title)).slice(0, 8).map((p) => ({ group: "Projects", label: p.title, icon: FolderIcon, to: `/projects/${p.id}` })) : []),
      ...(s ? (clients.data ?? []).filter((c) => match(c.name)).slice(0, 5).map((c) => ({ group: "Clients", label: c.name, icon: BriefcaseIcon, to: `/clients/${c.id}` })) : []),
    ];
  }, [q, projects.data, clients.data]);

  const go = (it) => { if (!it) return; onClose(); navigate(it.to); };
  const at = Math.min(sel, Math.max(0, items.length - 1));
  let lastGroup = "";

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette glass" role="dialog" aria-label="Search">
        <div className="q">
          <SearchIcon />
          <input
            ref={inputRef}
            value={q}
            placeholder="Search projects, clients, pages…"
            onChange={(e) => { setQ(e.target.value); setSel(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setSel(Math.min(items.length - 1, at + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setSel(Math.max(0, at - 1)); }
              if (e.key === "Enter") go(items[at]);
              if (e.key === "Escape") onClose();
            }}
          />
          <span className="kbd">Esc</span>
        </div>
        <div className="res">
          {!items.length && <div className="grp" style={{ padding: 16 }}>No results</div>}
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? <div className="grp">{it.group}</div> : null;
            lastGroup = it.group;
            const Icon = it.icon;
            return (
              <div key={`${it.group}-${it.to}`}>
                {head}
                <button className={`ri ${i === at ? "on" : ""}`} onMouseEnter={() => setSel(i)} onClick={() => go(it)}>
                  <Icon className="ic sm" />{it.label}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function AppLayout() {
  const { me } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [palette, setPalette] = useState(false);

  // Adopt the appearance saved on the member row once it has loaded.
  useEffect(() => { syncFromMember(me); }, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard shortcuts from the sample: Ctrl K search, 1–7 jump to a page.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette(true); return; }
      if (isTyping() || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("[role=dialog][aria-modal=true]")) return;
      const i = "1234567".indexOf(e.key);
      if (i >= 0) navigate(NAV[i].to);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [navigate]);

  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);

  return (
    <>
      <div className="wall" />
      <Sidebar />
      <Actions onSearch={() => setPalette(true)} />
      <main className="app-main">
        <div className="page" key={location.pathname}>
          <Outlet />
        </div>
      </main>
      {palette && <Palette onClose={() => setPalette(false)} />}
    </>
  );
}
