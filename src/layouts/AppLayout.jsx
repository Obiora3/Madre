// The board-style shell: a top bar (menu, search, Create, theme, alerts, you), the My tasks panel
// on the left, the page in a rounded panel, and a floating dock (My tasks, Planner, Project, Switch projects).
// Board pages (a project) fill their panel with a scenic backdrop; other pages sit on a plain panel.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useMatches, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { useTheme } from "../lib/theme.js";
import { useBackdrop } from "../lib/backdrops.js";
import { timeAgo } from "../lib/format.js";
import { useClients, useLookup, useMembers, useMyMentions, useMyTasks, useProjects, useWorkspaceActivity } from "../lib/queries.js";
import { Avatar, Logo } from "../components/ui.jsx";
import { Dropdown } from "../components/controls.jsx";
import { Inbox } from "../components/Inbox.jsx";
import { CreateTaskDialog } from "../components/CreateTaskDialog.jsx";
import {
  BellIcon, BoardIcon, BoardsIcon, BriefcaseIcon, CalendarIcon, FolderIcon, GridIcon, HomeIcon, InboxIcon, LogOutIcon,
  MoonIcon, PlusIcon, SearchIcon, SettingsIcon, SunIcon, UserIcon,
} from "../components/icons.jsx";

const INBOX_KEY = "madre-inbox-open";
const LAST_BOARD = "madre-last-board";

function useInboxOpen() {
  const [open, setOpen] = useState(() => {
    try { const v = localStorage.getItem(INBOX_KEY); if (v !== null) return v === "1"; } catch {}
    return window.innerWidth >= 1100;
  });
  useEffect(() => { try { localStorage.setItem(INBOX_KEY, open ? "1" : "0"); } catch {} }, [open]);
  return [open, setOpen];
}

export function AppLayout() {
  const location = useLocation();
  const matches = useMatches();
  const isBoard = matches.some((m) => m.handle?.board);
  const [inboxOpen, setInboxOpen] = useInboxOpen();
  const [creatingTask, setCreatingTask] = useState(false);
  const boardId = matches.find((m) => m.handle?.board)?.params?.projectId;
  const isMobile = useIsMobile();

  // Remember the last board for the dock's Board button.
  useEffect(() => { if (boardId) try { localStorage.setItem(LAST_BOARD, boardId); } catch {} }, [boardId]);
  // On a phone My tasks is an overlay: close it when moving to another page.
  useEffect(() => { if (isMobile) setInboxOpen(false); }, [location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex h-full flex-col bg-canvas">
      <TopBar onCreateTask={() => setCreatingTask(true)} />

      <div className="flex min-h-0 flex-1 gap-3 px-0 pb-0 md:px-3 md:pb-3">
        {inboxOpen && (
          <>
            {isMobile && <div className="fixed inset-0 z-30 bg-black/50" onClick={() => setInboxOpen(false)} />}
            <aside
              aria-label="My tasks"
              className={`${isMobile ? "fixed inset-y-12 left-0 z-40 w-[82vw] max-w-[300px]" : "w-[272px] shrink-0"} overflow-hidden rounded-none border-line bg-gradient-to-b from-[#dfe9fb] to-[#cfdcf5] shadow-xl md:rounded-xl dark:from-[#1c2b4a] dark:to-[#0f1b36]`}
            >
              <Inbox onClose={() => setInboxOpen(false)} />
            </aside>
          </>
        )}

        <main className="relative min-w-0 flex-1 overflow-hidden md:rounded-xl">
          {isBoard ? (
            <BoardFrame projectId={boardId}><Outlet /></BoardFrame>
          ) : (
            <div className="h-full overflow-y-auto bg-surface md:rounded-xl md:border md:border-line">
              <div className="page-in mx-auto max-w-6xl px-4 pt-6 pb-28 md:px-8" key={location.pathname}>
                <Outlet />
              </div>
            </div>
          )}
        </main>
      </div>

      <Dock inboxOpen={inboxOpen} onToggleInbox={() => setInboxOpen((o) => !o)} />
      <CreateTaskDialog open={creatingTask} onClose={() => setCreatingTask(false)} defaultProjectId={boardId} />
    </div>
  );
}

/** A project's backdrop behind its board. */
function BoardFrame({ projectId, children }) {
  const { style } = useBackdrop(projectId);
  return <div className="backdrop h-full overflow-hidden" style={style}>{children}</div>;
}

function useIsMobile() {
  const [m, setM] = useState(() => window.innerWidth < 768);
  useEffect(() => {
    const on = () => setM(window.innerWidth < 768);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return m;
}

// ── Top bar ──────────────────────────────────────────────────────────────────

const MENU = [
  { to: "/", label: "Home", icon: HomeIcon, end: true },
  { to: "/projects", label: "Projects", icon: FolderIcon },
  { to: "/clients", label: "Clients", icon: BriefcaseIcon },
  { to: "/settings", label: "Settings", icon: SettingsIcon },
];

function TopBar({ onCreateTask }) {
  const { me, signOut } = useAuth();
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const iconBtn = "rounded-md p-2 text-muted hover:bg-surface-2 hover:text-ink-strong";

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 px-2 md:px-3">
      <Dropdown label="Menu" width={200} buttonClassName={iconBtn} button={<GridIcon />}>
        {(close) => (
          <nav className="py-1 text-sm">
            {MENU.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} onClick={close}
                className={({ isActive }) => `flex items-center gap-2.5 rounded-md px-3 py-2 hover:bg-surface-2 ${isActive ? "font-semibold text-accent" : ""}`}>
                <Icon className="size-4" />{label}
              </NavLink>
            ))}
          </nav>
        )}
      </Dropdown>
      <Link to="/" className="mr-1 shrink-0 rounded-md px-1 py-1 hover:bg-surface-2" aria-label="Madre home">
        <span className="sm:hidden"><Logo withWordmark={false} /></span>
        <span className="hidden sm:inline"><Logo /></span>
      </Link>

      <Search />

      <Dropdown
        label="Create"
        width={200}
        buttonClassName="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-accent px-3 text-sm font-medium text-accent-ink hover:brightness-110"
        button={<><PlusIcon className="size-4 md:hidden" /><span className="hidden md:inline">Create</span></>}
      >
        {(close) => (
          <div className="py-1 text-sm">
            {[
              ["Task", "Add a task to any project", () => onCreateTask()],
              ["Project", "Start a new project", () => navigate("/projects?new=1")],
              ["Client", "Add a brand you work with", () => navigate("/clients?new=1")],
            ].map(([label, hint, run]) => (
              <button key={label} onClick={() => { close(); run(); }} className="block w-full rounded-md px-3 py-2 text-left hover:bg-surface-2">
                <span className="block font-medium text-ink-strong">{label}</span>
                <span className="block text-xs text-muted">{hint}</span>
              </button>
            ))}
          </div>
        )}
      </Dropdown>

      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        <button onClick={toggle} title="Toggle theme" aria-label="Toggle theme" className={iconBtn}>
          {theme === "dark" ? <SunIcon /> : <MoonIcon />}
        </button>
        <Alerts iconBtn={iconBtn} />
        <Dropdown
          label="Your account"
          width={220}
          buttonClassName="ml-1 rounded-full ring-offset-2 ring-offset-canvas hover:ring-2 hover:ring-accent"
          button={<Avatar name={me?.name} src={me?.avatar_url} size={30} />}
        >
          {(close) => (
            <div className="py-1 text-sm">
              <div className="border-b border-line px-3 pb-2">
                <p className="truncate font-semibold text-ink-strong">{me?.name}</p>
                <p className="truncate text-xs text-muted">{me?.email}</p>
              </div>
              <Link to="/settings/profile" onClick={close} className="mt-1 flex items-center gap-2 rounded-md px-3 py-2 hover:bg-surface-2"><UserIcon className="size-4" />Profile and alerts</Link>
              <Link to="/settings/team" onClick={close} className="flex items-center gap-2 rounded-md px-3 py-2 hover:bg-surface-2"><SettingsIcon className="size-4" />Team and workspace</Link>
              <button onClick={() => { close(); signOut(); }} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left hover:bg-surface-2"><LogOutIcon className="size-4" />Sign out</button>
            </div>
          )}
        </Dropdown>
      </div>
    </header>
  );
}

/** Search boards, your tasks and clients. Ctrl/⌘ K focuses it. */
function Search() {
  const navigate = useNavigate();
  const projects = useProjects();
  const clients = useClients();
  const tasks = useMyTasks();
  const projectById = useLookup(projects);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const inputRef = useRef(null);
  const boxRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); inputRef.current?.focus(); } };
    const onDown = (e) => { if (!boxRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onDown); };
  }, []);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const hit = (t) => t?.toLowerCase().includes(s);
    return [
      ...(projects.data ?? []).filter((p) => !p.archived_at && hit(p.title)).slice(0, 6).map((p) => ({ group: "Projects", label: p.title, to: `/projects/${p.id}` })),
      ...(tasks.data ?? []).filter((t) => hit(t.title)).slice(0, 6).map((t) => ({ group: "Your tasks", label: t.title, hint: projectById.get(t.project_id)?.title, to: `/projects/${t.project_id}?task=${t.id}` })),
      ...(clients.data ?? []).filter((c) => hit(c.name)).slice(0, 4).map((c) => ({ group: "Clients", label: c.name, to: `/clients/${c.id}` })),
    ];
  }, [q, projects.data, tasks.data, clients.data, projectById]);

  const go = (r) => { if (!r) return; setOpen(false); setQ(""); inputRef.current?.blur(); navigate(r.to); };
  let lastGroup = "";

  return (
    <div ref={boxRef} className="relative min-w-0 flex-1 md:max-w-3xl">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" />
      <input
        ref={inputRef}
        value={q}
        onChange={(e) => { setQ(e.target.value); setSel(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setSel((i) => Math.min(results.length - 1, i + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setSel((i) => Math.max(0, i - 1)); }
          if (e.key === "Enter") go(results[sel]);
          if (e.key === "Escape") { setOpen(false); e.currentTarget.blur(); }
        }}
        placeholder="Search"
        aria-label="Search projects, tasks and clients"
        className="h-8 w-full rounded-md border border-line bg-surface-2/60 pr-3 pl-8 text-sm text-ink-strong placeholder:text-faint focus:border-accent focus:bg-surface focus:outline-none"
      />
      {open && q.trim() && (
        <div className="absolute top-10 right-0 left-0 z-50 max-h-96 overflow-y-auto rounded-lg border border-line bg-surface p-1.5 shadow-2xl">
          {!results.length && <p className="px-3 py-3 text-sm text-muted">Nothing matches “{q}”.</p>}
          {results.map((r, i) => {
            const head = r.group !== lastGroup ? <p className="px-3 pt-2 pb-1 text-xs font-semibold text-muted">{r.group}</p> : null;
            lastGroup = r.group;
            return (
              <div key={`${r.group}-${r.to}`}>
                {head}
                <button onMouseEnter={() => setSel(i)} onClick={() => go(r)}
                  className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm ${i === sel ? "bg-surface-2" : ""}`}>
                  <span className="truncate text-ink-strong">{r.label}</span>
                  {r.hint && <span className="ml-auto shrink-0 truncate text-xs text-muted">{r.hint}</span>}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const SEEN_KEY = "madre-alerts-seen";

/** Recent team activity, with a dot for anything new since you last looked. */
function Alerts({ iconBtn }) {
  const { me } = useAuth();
  const activity = useWorkspaceActivity(15);
  const members = useLookup(useMembers());
  const [seen, setSeen] = useState(() => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; } });
  const mentions = useMyMentions();
  const projects = useProjects();
  // For you: comments that mention you, and blocked tasks in projects you lead.
  const blockedMine = (projects.data ?? [])
    .filter((p) => p.owner_id === me.id && !p.archived_at)
    .map((p) => ({ project: p, count: p.tasks.filter((t) => t.status === "blocked").length }))
    .filter((b) => b.count > 0);
  const unread = (activity.data ?? []).some((a) => a.actor_id !== me.id && Date.parse(a.created_at) > seen)
    || (mentions.data ?? []).some((c) => Date.parse(c.created_at) > seen);

  return (
    <Dropdown
      label="Recent activity"
      width={320}
      buttonClassName={`relative ${iconBtn}`}
      button={<><BellIcon />{unread && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-danger" />}</>}
    >
      {(close) => {
        if (unread) { const now = Date.now(); setTimeout(() => { setSeen(now); try { localStorage.setItem(SEEN_KEY, String(now)); } catch {} }, 0); }
        return (
          <div className="max-h-[28rem] overflow-y-auto py-1 text-sm">
            {(mentions.data?.length > 0 || blockedMine.length > 0) && (
              <div className="mb-1 border-b border-line pb-1" aria-label="For you">
                <p className="px-3 pb-1 text-xs font-semibold text-muted">For you</p>
                {blockedMine.map(({ project, count }) => (
                  <Link key={project.id} onClick={close} to={`/projects/${project.id}`} className="flex items-center gap-2.5 rounded-md px-3 py-2 hover:bg-surface-2">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-danger/15 text-xs font-bold text-danger">{count}</span>
                    <span className="min-w-0 leading-snug">{count === 1 ? "1 task is" : `${count} tasks are`} blocked in <b className="text-ink-strong">{project.title}</b></span>
                  </Link>
                ))}
                {mentions.data?.slice(0, 5).map((c) => {
                  const who = members.get(c.author_id);
                  return (
                    <Link key={c.id} onClick={close} to={`/projects/${c.project_id}${c.task_id ? `?task=${c.task_id}` : ""}`} className="flex gap-2.5 rounded-md px-3 py-2 hover:bg-surface-2">
                      <Avatar name={who?.name ?? "Someone"} src={who?.avatar_url} size={24} />
                      <span className="min-w-0">
                        <span className="block leading-snug"><b className="text-ink-strong">{who?.name?.split(" ")[0] ?? "Someone"}</b> mentioned you</span>
                        <span className="block truncate text-xs text-muted">“{c.body}”</span>
                        <span className="block text-xs text-faint">{timeAgo(c.created_at)}</span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
            <p className="px-3 pb-1 text-xs font-semibold text-muted">Recent activity</p>
            {!activity.data?.length && <p className="px-3 py-3 text-muted">Nothing yet.</p>}
            {activity.data?.map((a) => {
              const who = members.get(a.actor_id);
              return (
                <Link key={a.id} onClick={close} to={a.project_id ? `/projects/${a.project_id}${a.task_id ? `?task=${a.task_id}` : ""}` : "/"}
                  className="flex gap-2.5 rounded-md px-3 py-2 hover:bg-surface-2">
                  <Avatar name={who?.name ?? "Someone"} src={who?.avatar_url} size={24} />
                  <span className="min-w-0">
                    <span className="block leading-snug"><b className="text-ink-strong">{who?.name?.split(" ")[0] ?? "Someone"}</b> {a.kind === "comment" ? "commented" : a.summary}</span>
                    <span className="block text-xs text-faint">{timeAgo(a.created_at)}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        );
      }}
    </Dropdown>
  );
}

// ── Dock ─────────────────────────────────────────────────────────────────────

function Dock({ inboxOpen, onToggleInbox }) {
  const location = useLocation();
  const navigate = useNavigate();
  const projects = useProjects();
  const onBoard = /^\/projects\/[^/]+$/.test(location.pathname);
  const onPlanner = location.pathname === "/projects" && new URLSearchParams(location.search).get("view") === "timeline";
  const lastBoard = (() => { try { return localStorage.getItem(LAST_BOARD); } catch { return null; } })();
  const boardExists = (projects.data ?? []).some((p) => p.id === lastBoard);

  const item = (active) =>
    `relative inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${active ? "bg-accent-soft text-accent" : "text-ink-strong hover:bg-surface-2"}`;
  const bar = <span className="absolute inset-x-3 -bottom-0.5 h-0.5 rounded-full bg-accent" />;

  const running = (projects.data ?? []).filter((p) => p.status !== "done" && !p.archived_at);

  return (
    <nav aria-label="Dock" className="fixed bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-line bg-dock p-1.5 shadow-2xl backdrop-blur">
      <button className={item(inboxOpen)} onClick={onToggleInbox} aria-pressed={inboxOpen} aria-label="My tasks">
        <InboxIcon className="size-4" /><span className="hidden sm:inline">My tasks</span>{inboxOpen && bar}
      </button>
      <button className={item(onPlanner)} onClick={() => navigate("/projects?view=timeline")} aria-label="Planner">
        <CalendarIcon className="size-4" /><span className="hidden sm:inline">Planner</span>{onPlanner && bar}
      </button>
      <button className={item(onBoard)} onClick={() => navigate(boardExists ? `/projects/${lastBoard}` : "/projects")} aria-label="Project">
        <BoardIcon className="size-4" /><span className="hidden sm:inline">Project</span>{onBoard && bar}
      </button>
      <span className="mx-0.5 h-6 w-px bg-line" />
      <Dropdown
        label="Switch projects"
        width={260}
        buttonClassName={item(false)}
        button={<><BoardsIcon className="size-4" /><span className="hidden sm:inline">Switch projects</span></>}
      >
        {(close) => (
          <div className="max-h-80 overflow-y-auto py-1 text-sm">
            <p className="px-3 pb-1 text-xs font-semibold text-muted">Your projects</p>
            {running.map((p) => <BoardLink key={p.id} project={p} onClick={close} />)}
            {!running.length && <p className="px-3 py-2 text-muted">No projects yet.</p>}
            <Link to="/projects" onClick={close} className="mt-1 flex items-center gap-2 rounded-md border-t border-line px-3 pt-2 pb-1.5 text-accent hover:bg-surface-2">
              <PlusIcon className="size-4" />All projects
            </Link>
          </div>
        )}
      </Dropdown>
    </nav>
  );
}

function BoardLink({ project, onClick }) {
  const { style } = useBackdrop(project.id);
  return (
    <Link to={`/projects/${project.id}`} onClick={onClick} className="flex items-center gap-2.5 rounded-md px-3 py-1.5 hover:bg-surface-2">
      <span className="backdrop h-6 w-9 shrink-0 rounded" style={style} />
      <span className="truncate text-ink-strong">{project.title}</span>
    </Link>
  );
}
