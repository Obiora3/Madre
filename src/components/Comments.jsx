// A comment thread with a composer. Used for project discussion and on each task.
import { Fragment, useState } from "react";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Avatar, Button } from "./ui.jsx";
import { ConfirmDialog } from "./controls.jsx";
import { SendIcon } from "./icons.jsx";
import { timeAgo } from "../lib/format.js";

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;

/** Plain text with line breaks kept and web links made clickable. */
function RichText({ text }) {
  return text.split(URL_RE).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="break-all text-accent underline">
        {part}
      </a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

export function CommentThread({ comments, members, onPost, onEdit, onDelete, placeholder = "Write a comment…", emptyText }) {
  const { me, isAdmin } = useAuth();
  const memberById = new Map(members.map((m) => [m.id, m]));
  const [editingId, setEditingId] = useState(null);
  const [deleting, setDeleting] = useState(null);

  return (
    <div>
      {comments.length === 0 && emptyText && <p className="mb-3 text-sm text-muted">{emptyText}</p>}
      <ul className="space-y-4">
        {comments.map((c) => {
          const author = memberById.get(c.author_id);
          const mine = c.author_id === me.id;
          return (
            <li key={c.id} className="group flex gap-3">
              <Avatar name={author?.name ?? "Former member"} src={author?.avatar_url} size={30} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-medium">{author?.name ?? "Former member"}</span>
                  <time dateTime={c.created_at} title={new Date(c.created_at).toLocaleString()} className="text-xs text-faint">
                    {timeAgo(c.created_at)}
                  </time>
                  {(mine || isAdmin) && editingId !== c.id && (
                    <span className="ml-auto flex gap-2 text-xs text-muted opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                      {mine && <button onClick={() => setEditingId(c.id)} className="hover:text-ink">Edit</button>}
                      <button onClick={() => setDeleting(c)} className="hover:text-danger">Delete</button>
                    </span>
                  )}
                </p>
                {editingId === c.id ? (
                  <Composer
                    initial={c.body}
                    submitLabel="Save"
                    onCancel={() => setEditingId(null)}
                    onSubmit={async (body) => { await onEdit(c.id, body); setEditingId(null); }}
                  />
                ) : (
                  <p className="mt-0.5 whitespace-pre-wrap break-words"><RichText text={c.body} /></p>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <div className={comments.length ? "mt-5" : ""}>
        <Composer placeholder={placeholder} onSubmit={onPost} withAvatar={me} />
      </div>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={async () => { await onDelete(deleting.id); setDeleting(null); }}
        title="Delete comment?"
      >
        This comment will be permanently deleted.
      </ConfirmDialog>
    </div>
  );
}

function Composer({ initial = "", placeholder, submitLabel = "Post", onSubmit, onCancel, withAvatar }) {
  const [body, setBody] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e?.preventDefault();
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      await onSubmit(text);
      if (!onCancel) setBody("");
    } catch {
      // shown as a toast; keep the text so nothing is lost
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-1 flex gap-3">
      {withAvatar && <Avatar name={withAvatar.name} src={withAvatar.avatar_url} size={30} />}
      <div className="min-w-0 flex-1 rounded-lg border border-line bg-surface focus-within:border-accent">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
            if (e.key === "Escape" && onCancel) { e.stopPropagation(); onCancel(); }
          }}
          placeholder={placeholder}
          aria-label={placeholder ?? "Edit comment"}
          rows={body.includes("\n") || body.length > 80 ? 3 : 1}
          autoFocus={Boolean(onCancel)}
          className="block w-full resize-none bg-transparent px-3 py-2 placeholder:text-faint focus:outline-none"
        />
        {(body.trim() || onCancel) && (
          <div className="flex items-center justify-end gap-2 border-t border-line px-2 py-1.5">
            <span className="mr-auto hidden pl-1 text-xs text-faint sm:inline">Ctrl + Enter to send</span>
            {onCancel && <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
            <Button type="submit" size="sm" loading={busy} disabled={!body.trim()}>
              {!onCancel && <SendIcon className="size-3.5" />}{submitLabel}
            </Button>
          </div>
        )}
      </div>
    </form>
  );
}
