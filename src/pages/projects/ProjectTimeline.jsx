import { useEffect, useMemo, useRef } from "react";
import { Link } from "react-router";
import { PROJECT_STATUSES, byId } from "../../lib/constants.js";
import { addDays, daysBetween, formatDate, parseDate, today } from "../../lib/format.js";

const LABEL_W = 208;

// Gantt-style view: one bar per project from start to due date, with a line for today.
export function ProjectTimeline({ projects }) {
  const scrollRef = useRef(null);

  const { rows, undated, start, days, dayW } = useMemo(() => {
    const now = today();
    const rows = [];
    const undated = [];
    for (const p of projects) {
      const s = parseDate(p.start_date);
      const d = parseDate(p.due_date);
      if (!s && !d) { undated.push(p); continue; }
      // Missing start: assume a week before the due date. Missing due: a week after start.
      rows.push({ project: p, from: s ?? addDays(d, -7), to: d ?? addDays(s, 7), guessed: !s || !d });
    }
    rows.sort((a, b) => a.from - b.from);
    const min = new Date(Math.min(now, ...rows.map((r) => r.from)));
    const max = new Date(Math.max(now, ...rows.map((r) => r.to)));
    const start = new Date(min.getFullYear(), min.getMonth(), 1);
    const end = new Date(max.getFullYear(), max.getMonth() + 1, 1);
    const days = daysBetween(start, end);
    const dayW = days <= 100 ? 12 : days <= 200 ? 7 : 4;
    return { rows, undated, start, days, dayW };
  }, [projects]);

  const months = useMemo(() => {
    const list = [];
    for (let m = new Date(start); daysBetween(start, m) < days; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      const next = new Date(m.getFullYear(), m.getMonth() + 1, 1);
      list.push({
        key: m.toISOString(),
        left: daysBetween(start, m) * dayW,
        width: daysBetween(m, next) * dayW,
        label: m.toLocaleDateString(undefined, { month: "short", year: m.getMonth() === 0 || list.length === 0 ? "numeric" : undefined }),
      });
    }
    return list;
  }, [start, days, dayW]);

  const todayX = daysBetween(start, today()) * dayW;
  const trackW = days * dayW;

  // Open scrolled to today rather than to the start of the earliest project.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollLeft = Math.max(0, todayX - 160);
  }, [todayX]);

  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <div ref={scrollRef} className="overflow-x-auto rounded-xl border border-line bg-surface">
          <div className="relative" style={{ width: LABEL_W + trackW }}>
            {/* month header */}
            <div className="sticky top-0 flex border-b border-line text-xs text-muted">
              <div className="sticky left-0 z-20 shrink-0 border-r border-line bg-surface px-3 py-2 font-medium" style={{ width: LABEL_W }}>
                Project
              </div>
              <div className="relative h-8" style={{ width: trackW }}>
                {months.map((m) => (
                  <div key={m.key} className="absolute inset-y-0 border-l border-line px-2 py-2" style={{ left: m.left, width: m.width }}>
                    {m.label}
                  </div>
                ))}
              </div>
            </div>

            {/* rows */}
            <ul>
              {rows.map(({ project: p, from, to, guessed }) => {
                const status = byId(PROJECT_STATUSES, p.status);
                const left = daysBetween(start, from) * dayW;
                const width = Math.max(dayW, (daysBetween(from, to) + 1) * dayW);
                return (
                  <li key={p.id} className="flex border-b border-line last:border-b-0">
                    <Link
                      to={`/projects/${p.id}`}
                      className="sticky left-0 z-10 block shrink-0 truncate border-r border-line bg-surface px-3 py-2.5 font-medium hover:text-accent"
                      style={{ width: LABEL_W }}
                    >
                      {p.title}
                    </Link>
                    <div className="relative" style={{ width: trackW }}>
                      {months.map((m) => <div key={m.key} className="absolute inset-y-0 border-l border-line/60" style={{ left: m.left }} />)}
                      <Link
                        to={`/projects/${p.id}`}
                        title={`${p.title}: ${formatDate(p.start_date) || "?"} – ${formatDate(p.due_date) || "?"}`}
                        className="absolute top-2 flex h-7 items-center overflow-hidden rounded-md px-2 text-xs font-medium whitespace-nowrap text-white hover:brightness-110"
                        style={{
                          left, width, background: status.color,
                          ...(guessed && { backgroundImage: "repeating-linear-gradient(135deg, transparent 0 6px, rgba(255,255,255,.25) 6px 12px)" }),
                        }}
                      >
                        {p.done}/{p.total}
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* today line */}
            <div className="pointer-events-none absolute top-0 bottom-0 z-[5] w-px bg-danger" style={{ left: LABEL_W + todayX }}>
              <span className="absolute top-1.5 -translate-x-1/2 rounded bg-danger px-1 text-[10px] font-medium text-white">Today</span>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        {PROJECT_STATUSES.map((s) => (
          <span key={s.id} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: s.color }} />{s.label}
          </span>
        ))}
        <span>Striped bars are missing a start or due date.</span>
      </div>

      {undated.length > 0 && (
        <p className="text-sm text-muted">
          No dates set:{" "}
          {undated.map((p, i) => (
            <span key={p.id}>{i > 0 && ", "}<Link to={`/projects/${p.id}`} className="text-ink hover:text-accent">{p.title}</Link></span>
          ))}
        </p>
      )}
    </div>
  );
}
