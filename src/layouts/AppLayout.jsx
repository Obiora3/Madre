// The app shell from the Pane sample: wallpaper, floating glass sidebar, top-right action pill
// and the page area. The dynamic island is rendered once by <Toaster /> (main.jsx).
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { effectiveTheme, getAppearance, setAppearance, syncFromMember, useAppearance } from "../lib/appearance.js";
import { endFocus, getFocusStatus, loadFocus, setBreakGetter, startFocus, togglePause, useFocus } from "../lib/focus.js";
import { timeAgo } from "../lib/format.js";
import { useRealtime } from "../lib/realtime.js";
import { useAllTasks, useClients, useLookup, useMembers, useProjects, useTaskExtras, useWorkspaceActivity } from "../lib/queries.js";
import { Avatar, Logo } from "../components/ui.jsx";
import {
  BellIcon, BriefcaseIcon, CalendarIcon, ChartIcon, FolderIcon, HomeIcon, MoonIcon, PlusIcon, SearchIcon,
  SettingsIcon, SunIcon, TasksIcon, TimerIcon, UsersIcon,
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

/**
 * The activity that concerns me, as the sample's bell shows it: tasks assigned to me, blocked
 * tasks in projects I lead, and comments on my tasks or projects. Never my own actions.
 */
function personalNotifications(activity, { me, tasks, projects }) {
  const out = [];
  for (const a of activity) {
    if (!a.actor_id || a.actor_id === me.id) continue;
    const task = a.task_id ? tasks.get(a.task_id) : null;
    const project = a.project_id ? projects.get(a.project_id) : null;
    const leadsProject = project?.owner_id === me.id;
    const title = task ? `“${task.title}”` : "a task";
    let text = null;
    if (a.kind === "task_assigned" && a.meta?.to === me.id) text = `assigned you ${title}`;
    else if (a.kind === "task_created" && task?.assignee_id === me.id) text = `gave you a new task: ${title}`;
    else if (a.kind === "task_status" && a.meta?.to === "blocked" && leadsProject) text = `marked ${title} as blocked in ${project.title}`;
    else if (a.kind === "comment" || a.kind === "comment_mention") {
      const where = task ? title : `“${project?.title ?? "a project"}”`;
      if (a.meta?.mentions?.includes(me.id)) text = `mentioned you in ${where}`;
      else if (a.kind === "comment" && a.meta?.reply_to === me.id) text = `replied to your comment on ${where}`;
      else if (a.kind === "comment" && (task?.assignee_id === me.id || leadsProject)) text = `commented on ${where}`;
      if (text) {
        const cid = a.meta?.comment_id ? `comment=${a.meta.comment_id}` : "";
        const to = a.project_id
          ? `/projects/${a.project_id}?${task ? `task=${a.task_id}` : "tab=discussion"}${cid ? `&${cid}` : ""}`
          : "/";
        out.push({ ...a, text, snippet: a.meta?.snippet, to });
        if (out.length >= 20) break;
        continue;
      }
    }
    else if (a.kind?.startsWith("meeting_") && a.meta?.to?.includes(me.id)) {
      const when = a.meta.starts_at ? new Date(a.meta.starts_at).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
      const name = `“${a.meta.title ?? "a meeting"}”`;
      text = { meeting_invited: `invited you to ${name}`, meeting_updated: `moved ${name}`, meeting_cancelled: `cancelled ${name}` }[a.kind];
      if (text && when) text += a.kind === "meeting_updated" ? ` to ${when}` : ` · ${when}`;
      if (text) { out.push({ ...a, text, to: "/calendar" }); if (out.length >= 20) break; continue; }
    }
    if (text) out.push({ ...a, text });
    if (out.length >= 20) break;
  }
  return out;
}

function Actions({ onSearch }) {
  const { me } = useAuth();
  const navigate = useNavigate();
  const appearance = useAppearance();
  const dark = effectiveTheme(appearance) === "dark";
  const [open, setOpen] = useState(false);
  const activity = useWorkspaceActivity(60);
  const members = useLookup(useMembers());
  const tasks = useLookup(useAllTasks());
  const projects = useLookup(useProjects());
  const [seen, setSeen] = useState(() => { try { return Number(localStorage.getItem(BELL_KEY)) || 0; } catch { return 0; } });
  const mine = useMemo(() => personalNotifications(activity.data ?? [], { me, tasks, projects }), [activity.data, me, tasks, projects]);
  const unreadCount = mine.filter((n) => Date.parse(n.created_at) > seen).length;
  const ref = useRef(null);
  const focusing = useFocus().status !== "idle";

  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  // What was unread when the menu opened stays highlighted while it is open.
  const seenAtOpen = useRef(seen);
  function toggleBell() {
    if (!open) seenAtOpen.current = seen;
    setOpen((o) => !o);
    const now = Date.now();
    setSeen(now);
    try { localStorage.setItem(BELL_KEY, String(now)); } catch {}
  }

  return (
    <div ref={ref}>
      <div className="actions glass">
        <button className="act-btn" data-act="search" title="Search (Ctrl K)" aria-label="Search" onClick={onSearch}><SearchIcon /></button>
        <button className="act-btn" data-act="new" title="New task (N)" aria-label="New task" onClick={() => navigate("/tasks?new=1")}><PlusIcon /></button>
        <button className="act-btn" data-act="theme" title="Toggle theme" aria-label="Toggle theme" onClick={() => setAppearance({ theme: dark ? "light" : "dark" }, me.id)}>
          {dark ? <SunIcon /> : <MoonIcon />}
        </button>
        <button
          className="act-btn"
          data-act="bell"
          title="Notifications"
          aria-label={unreadCount ? `Notifications, ${unreadCount} new` : "Notifications"}
          aria-expanded={open}
          onClick={toggleBell}
        >
          <BellIcon />{unreadCount > 0 && <span className="dot" />}
        </button>
      </div>
      {open && (
        <div className="dropdown glass" role="dialog" aria-label="Notifications">
          <div className="flex items-baseline justify-between px-2.5 py-2">
            <b>Notifications</b>
            {focusing && <span className="text-[11px] text-muted">Held during focus</span>}
          </div>
          {!mine.length && <p className="px-2.5 py-3 text-muted">Nothing for you yet. You'll see tasks assigned to you, meeting invites, blocked work in your projects, @mentions, replies and comments on your tasks.</p>}
          {mine.map((n) => {
            const who = members.get(n.actor_id);
            return (
              <Link
                key={n.id}
                to={n.to ?? (n.task_id && tasks.get(n.task_id) ? `/tasks?task=${n.task_id}` : n.project_id ? `/projects/${n.project_id}` : "/")}
                onClick={() => setOpen(false)}
                className={`nt ${Date.parse(n.created_at) > seenAtOpen.current ? "unread" : ""}`}
              >
                <Avatar name={who?.name ?? "Someone"} src={who?.avatar_url} size={24} />
                <div className="min-w-0">
                  <div><b>{who?.name?.split(" ")[0] ?? "Someone"}</b> {n.text}</div>
                  {n.snippet && <div className="truncate text-[11px] text-muted">“{n.snippet}”</div>}
                  <div className="when">{timeAgo(n.created_at)}</div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Ctrl K search: actions, tasks, projects, clients and pages. */
function Palette({ onClose }) {
  const navigate = useNavigate();
  const projects = useProjects();
  const clients = useClients();
  const tasks = useAllTasks();
  const focus = useFocus();
  const projectById = useLookup(projects);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef(null);
  useEffect(() => inputRef.current?.focus(), []);

  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    const match = (t) => !s || t.toLowerCase().includes(s);
    const actions = [
      { group: "Actions", label: "New task", icon: PlusIcon, to: "/tasks?new=1" },
      focus.status === "idle"
        ? { group: "Actions", label: "Start focus session", icon: TimerIcon, run: () => startFocus(getAppearance().session) }
        : { group: "Actions", label: "End focus session", icon: TimerIcon, run: () => endFocus(false) },
    ].filter((a) => match(a.label));
    return [
      ...actions,
      ...(s ? (tasks.data ?? []).filter((t) => match(t.title)).slice(0, 8).map((t) => ({ group: "Tasks", label: t.title, hint: projectById.get(t.project_id)?.title, icon: TasksIcon, to: `/tasks?task=${t.id}` })) : []),
      ...NAV.filter((n) => match(n.label)).map((n) => ({ group: "Pages", label: n.label, icon: n.icon, to: n.to })),
      ...(s ? (projects.data ?? []).filter((p) => match(p.title)).slice(0, 8).map((p) => ({ group: "Projects", label: p.title, icon: FolderIcon, to: `/projects/${p.id}` })) : []),
      ...(s ? (clients.data ?? []).filter((c) => match(c.name)).slice(0, 5).map((c) => ({ group: "Clients", label: c.name, icon: BriefcaseIcon, to: `/clients/${c.id}` })) : []),
    ];
  }, [q, projects.data, clients.data, tasks.data, focus.status, projectById]);

  const go = (it) => { if (!it) return; onClose(); if (it.run) it.run(); else navigate(it.to); };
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
            placeholder="Search tasks, projects, clients, pages…"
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
              <div key={`${it.group}-${it.to ?? it.label}`}>
                {head}
                <button className={`ri ${i === at ? "on" : ""}`} onMouseEnter={() => setSel(i)} onClick={() => go(it)}>
                  <Icon className="ic sm" />{it.label}{it.hint && <span className="k">{it.hint}</span>}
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
  const { me, workspace } = useAuth();
  useRealtime(workspace?.id, me?.id);
  useTaskExtras(); // checked once at load, so task dialogs open with all their fields
  const location = useLocation();
  const navigate = useNavigate();
  const [palette, setPalette] = useState(false);

  // Adopt the appearance saved on the member row, and load the focus session (again whenever the
  // tab comes back into view, so a session started or ended on another device shows up here).
  useEffect(() => {
    syncFromMember(me);
    setBreakGetter(() => getAppearance().brk);
    loadFocus(me.id);
    const again = () => document.visibilityState === "visible" && loadFocus(me.id);
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard shortcuts from the sample: Ctrl K search, N new task, F start/pause focus, 1–7 pages.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette(true); return; }
      if (isTyping() || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("[role=dialog][aria-modal=true]")) return;
      if (e.key === "n") { e.preventDefault(); navigate("/tasks?new=1"); return; }
      if (e.key === "f") {
        if (getFocusStatus() === "idle") startFocus(getAppearance().session); else togglePause();
        return;
      }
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
