// Board lists with drag and drop between them. Used for projects and tasks.
// Dragging uses the HTML5 API (mouse/trackpad); on touch screens cards are changed
// from their own page instead, so nothing here depends on dragging.
import { useState } from "react";

export function Kanban({ columns, items, statusOf = (item) => item.status, onMove, renderCard, footer }) {
  const [dragId, setDragId] = useState(null);
  const [overColumn, setOverColumn] = useState(null);

  function drop(columnId) {
    const item = items.find((i) => i.id === dragId);
    if (item && statusOf(item) !== columnId) onMove(item, columnId);
    setDragId(null);
    setOverColumn(null);
  }

  return (
    <div className="flex snap-x items-start gap-3 pb-2">
      {columns.map((col) => {
        const colItems = items.filter((i) => statusOf(i) === col.id);
        return (
          <section
            key={col.id}
            aria-label={col.label}
            onDragOver={(e) => { if (dragId) { e.preventDefault(); setOverColumn(col.id); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOverColumn(null); }}
            onDrop={(e) => { e.preventDefault(); drop(col.id); }}
            className={`flex max-h-full w-[78vw] max-w-[272px] shrink-0 snap-start flex-col rounded-xl bg-list p-2 shadow-lg transition sm:w-[272px] ${
              overColumn === col.id ? "ring-2 ring-accent" : ""
            }`}
          >
            <header className="flex items-center gap-2 px-2 pt-1.5 pb-2">
              <span className="size-2 shrink-0 rounded-full" style={{ background: col.color }} aria-hidden="true" />
              <h3 className="text-sm font-semibold text-ink-strong">{col.label}</h3>
              <span className="ml-auto text-xs text-muted">{colItems.length}</span>
            </header>
            <ul className="flex min-h-2 flex-col gap-2 overflow-y-auto">
              {colItems.map((item) => (
                <li
                  key={item.id}
                  draggable
                  onDragStart={(e) => { setDragId(item.id); e.dataTransfer.effectAllowed = "move"; }}
                  onDragEnd={() => { setDragId(null); setOverColumn(null); }}
                  className={`cursor-grab rounded-lg bg-card shadow-sm ring-1 ring-black/10 transition hover:ring-2 hover:ring-accent active:cursor-grabbing ${
                    dragId === item.id ? "rotate-2 opacity-40" : ""
                  }`}
                >
                  {renderCard(item)}
                </li>
              ))}
            </ul>
            {footer?.(col)}
          </section>
        );
      })}
    </div>
  );
}
