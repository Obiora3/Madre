import { useState } from "react";
import { DateButton, MemberSelect, PillSelect } from "../../components/controls.jsx";
import { Avatar } from "../../components/ui.jsx";
import { CheckIcon, ChevronRightIcon, MessageIcon, PlusIcon } from "../../components/icons.jsx";
import { PRIORITIES, TASK_STATUSES, byId } from "../../lib/constants.js";
import { dueInfo, dueToneClass } from "../../lib/format.js";
import { TaskBadges } from "../../components/Subtasks.jsx";

const cols = "md:grid-cols-[28px_minmax(0,1fr)_44px_120px_100px_128px]";

/** Tasks grouped by status, editable in place. Every status group is shown so tasks can be added to any. */
export function TaskList({ tasks, members, onUpdate, onCreate, onOpen, commentCounts = new Map() }) {
  const [collapsed, setCollapsed] = useState({ done: true });
  const memberById = new Map(members.map((m) => [m.id, m]));

  return (
    <div className="space-y-4">
      {TASK_STATUSES.map((status) => {
        const rows = tasks.filter((t) => t.status === status.id);
        const isCollapsed = collapsed[status.id];
        return (
          <section key={status.id}>
            <button
              onClick={() => setCollapsed((c) => ({ ...c, [status.id]: !c[status.id] }))}
              aria-expanded={!isCollapsed}
              className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-ink"
            >
              <ChevronRightIcon className={`size-4 text-muted transition ${isCollapsed ? "" : "rotate-90"}`} />
              <span className="size-2 rounded-full" style={{ background: status.color }} aria-hidden="true" />
              {status.label}
              <span className="text-xs font-normal text-muted">{rows.length}</span>
            </button>

            {!isCollapsed && (
              <div className="glass overflow-hidden rounded-[22px]">
                {rows.length > 0 && (
                  <div className={`hidden border-b border-line px-3 py-2 text-xs font-medium text-muted md:grid md:gap-3 ${cols}`}>
                    <span />
                    <span>Task</span>
                    <span className="text-center">Owner</span>
                    <span className="text-center">Status</span>
                    <span className="text-center">Priority</span>
                    <span>Due</span>
                  </div>
                )}
                <ul className="divide-y divide-line">
                  {rows.map((t) => (
                    <TaskRow key={t.id} task={t} members={members} assignee={memberById.get(t.assignee_id)} comments={commentCounts.get(t.id)} onUpdate={onUpdate} onOpen={onOpen} />
                  ))}
                </ul>
                <QuickAdd onAdd={(title) => onCreate({ title, status: status.id })} bordered={rows.length > 0} />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function DoneCheckbox({ task, onUpdate }) {
  const done = task.status === "done";
  return (
    <button
      onClick={() => onUpdate(task.id, { status: done ? "todo" : "done" })}
      role="checkbox"
      aria-checked={done}
      aria-label={done ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
      className={`flex size-5 items-center justify-center rounded-full border-2 transition ${
        done ? "border-emerald-500 bg-emerald-500 text-white" : "border-faint text-transparent hover:border-emerald-500 hover:text-emerald-500"
      }`}
    >
      <CheckIcon className="size-3" />
    </button>
  );
}

function TaskRow({ task: t, members, assignee, comments, onUpdate, onOpen }) {
  const done = t.status === "done";
  const due = dueInfo(t.due_date, done);
  const priority = byId(PRIORITIES, t.priority);
  return (
    <li className={`grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2 hover:bg-surface-2/60 md:py-1.5 ${cols}`}>
      <DoneCheckbox task={t} onUpdate={onUpdate} />
      <button onClick={() => onOpen(t.id)} className="min-w-0 py-1 text-left">
        <span className="flex min-w-0 items-center gap-2">
          <span className={`truncate ${done ? "text-muted line-through" : "font-medium hover:text-accent"}`}>{t.title}</span>
          {comments > 0 && (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-muted" title={`${comments} comments`}>
              <MessageIcon className="size-3.5" />{comments}
            </span>
          )}
          <TaskBadges task={t} />
        </span>
        {/* phone: secondary line instead of columns */}
        <span className="mt-0.5 flex items-center gap-3 text-xs md:hidden">
          <span className="inline-flex items-center gap-1.5 text-muted">
            <span className="size-2 rounded-full" style={{ background: priority.color }} />{priority.label}
          </span>
          {due && <span className={dueToneClass[due.tone]}>{due.text}</span>}
        </span>
      </button>
      <span className="md:hidden">
        {assignee && <Avatar name={assignee.name} src={assignee.avatar_url} size={24} />}
      </span>
      <div className="hidden justify-center md:flex">
        <MemberSelect members={members} value={t.assignee_id} onChange={(assignee_id) => onUpdate(t.id, { assignee_id })} />
      </div>
      <div className="hidden md:block">
        <PillSelect label="Status" options={TASK_STATUSES} value={t.status} onChange={(status) => onUpdate(t.id, { status })} />
      </div>
      <div className="hidden md:block">
        <PillSelect label="Priority" options={PRIORITIES} value={t.priority} onChange={(priority) => onUpdate(t.id, { priority })} />
      </div>
      <div className="hidden md:block">
        <DateButton value={t.due_date} done={done} onChange={(due_date) => onUpdate(t.id, { due_date })} />
      </div>
    </li>
  );
}

/** "+ Add task" row: type a title and press Enter; stays open for the next one. */
export function QuickAdd({ onAdd, bordered = true, placeholder = "Add task" }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const value = title.trim();
    if (!value || busy) return;
    setBusy(true);
    try {
      await onAdd(value);
      setTitle("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={`flex items-center gap-3 px-3 py-1.5 ${bordered ? "border-t border-line" : ""}`}>
      <PlusIcon className="ml-0.5 size-4 shrink-0 text-faint" />
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        disabled={busy}
        className="h-8 min-w-0 flex-1 bg-transparent placeholder:text-faint focus:outline-none"
      />
      {title.trim() && <span className="hidden text-xs text-faint sm:inline">Enter to add</span>}
    </form>
  );
}
