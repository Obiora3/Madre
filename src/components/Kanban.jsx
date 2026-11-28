// Status board with drag and drop between columns. Used for projects and tasks.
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
    <div className="-mx-4 overflow-x-auto px-4 pb-2 md:mx-0 md:px-0">
      <div className="flex snap-x gap-3">
        {columns.map((col) => {
          const colItems = items.filter((i) => statusOf(i) === col.id);
          return (
            <section
              key={col.id}
              aria-label={col.label}
              onDragOver={(e) => { if (dragId) { e.preventDefault(); setOverColumn(col.id); } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOverColumn(null); }}
              onDrop={(e) => { e.preventDefault(); drop(col.id); }}
              className={`flex w-[78vw] max-w-72 shrink-0 snap-start flex-col rounded-xl bg-surface-2/70 p-2 transition sm:w-72 ${
                overColumn === col.id ? "ring-2 ring-accent" : ""
              }`}
            >
              <header className="mb-2 flex items-center gap-2 px-1.5 pt-1">
                <span className="size-2.5 rounded-full" style={{ background: col.color }} />
                <h3 className="text-sm font-semibold">{col.label}</h3>
                <span className="text-xs text-muted">{colItems.length}</span>
              </header>
              <ul className="flex min-h-16 flex-1 flex-col gap-2">
                {colItems.map((item) => (
                  <li
                    key={item.id}
                    draggable
                    onDragStart={(e) => { setDragId(item.id); e.dataTransfer.effectAllowed = "move"; }}
                    onDragEnd={() => { setDragId(null); setOverColumn(null); }}
                    className={`cursor-grab rounded-lg border border-line bg-surface shadow-sm active:cursor-grabbing ${
                      dragId === item.id ? "opacity-40" : ""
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
    </div>
  );
}
