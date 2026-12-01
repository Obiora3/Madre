// A comment thread with a composer. Used for project discussion and on each task.
// Type @ to mention a teammate (they get a bell entry and an email), reply to a comment (one level),
// react with an emoji, and attach files. Replies, reactions and attachments need the 20261207
// migration; before it, the thread works as plain comments.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Avatar, Button } from "./ui.jsx";
import { ConfirmDialog } from "./controls.jsx";
import { CloseIcon, FileIcon, PaperclipIcon, ReplyIcon, SendIcon, SmileIcon } from "./icons.jsx";
import { toast } from "./toast.jsx";
import { formatBytes, timeAgo } from "../lib/format.js";
import {
  COMMENT_REACTIONS, MAX_FILE_MB, fileDownloadUrl, useAttachmentPreviews, useCommentReactions, useDeleteComment,
  useSaveComment, useToggleReaction,
} from "../lib/queries.js";

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Members whose "@Full Name" appears in the text. */
export const mentionedIn = (text, members) => members.filter((m) => m.name && text.includes(`@${m.name}`)).map((m) => m.id);

/** Plain text with line breaks kept, web links clickable and @mentions highlighted. */
function RichText({ text, mentioned, meId }) {
  const names = mentioned.filter((m) => m.name).sort((a, b) => b.name.length - a.name.length);
  const mentionRe = names.length ? new RegExp(`(@(?:${names.map((m) => escapeRe(m.name)).join("|")}))`, "g") : null;
  const byName = new Map(names.map((m) => [`@${m.name}`, m]));
  return text.split(URL_RE).map((part, i) => {
    if (i % 2 === 1) {
      return <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="break-all text-accent underline">{part}</a>;
    }
    if (!mentionRe) return <Fragment key={i}>{part}</Fragment>;
    return (
      <Fragment key={i}>
        {part.split(mentionRe).map((bit, j) => {
          const m = j % 2 === 1 ? byName.get(bit) : null;
          if (!m) return <Fragment key={j}>{bit}</Fragment>;
          return (
            <span key={j} className={`rounded px-0.5 font-medium ${m.id === meId ? "bg-accent text-white" : "bg-accent-soft text-accent"}`}>{bit}</span>
          );
        })}
      </Fragment>
    );
  });
}

export function CommentThread({ projectId, taskId = null, comments, members, placeholder = "Write a comment…", emptyText }) {
  const { me, isAdmin } = useAuth();
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const save = useSaveComment(projectId);
  const remove = useDeleteComment(projectId);
  const reactionsQuery = useCommentReactions(projectId);
  const toggle = useToggleReaction(projectId);
  const extras = reactionsQuery.data != null; // replies, reactions and attachments are available
  const [editingId, setEditingId] = useState(null);
  const [replyTo, setReplyTo] = useState(null); // { parentId, prefill }
  const [deleting, setDeleting] = useState(null);
  const [params] = useSearchParams();
  const highlight = params.get("comment");

  const ids = new Set(comments.map((c) => c.id));
  const top = comments.filter((c) => !c.parent_id || !ids.has(c.parent_id));
  const repliesOf = new Map();
  for (const c of comments) if (c.parent_id && ids.has(c.parent_id)) repliesOf.set(c.parent_id, [...(repliesOf.get(c.parent_id) ?? []), c]);

  const imagePaths = comments.flatMap((c) => (c.attachments ?? []).filter((f) => f.type?.startsWith("image/")).map((f) => f.path));
  const previews = useAttachmentPreviews(imagePaths).data ?? {};

  const reactionsBy = useMemo(() => {
    const map = new Map();
    for (const r of reactionsQuery.data ?? []) {
      const forComment = map.get(r.comment_id) ?? new Map();
      forComment.set(r.emoji, [...(forComment.get(r.emoji) ?? []), r.member_id]);
      map.set(r.comment_id, forComment);
    }
    return map;
  }, [reactionsQuery.data]);

  // Arriving from an alert link (?comment=<id>): bring the comment into view and flash it.
  useEffect(() => {
    if (!highlight || !ids.has(highlight)) return;
    const el = document.getElementById(`comment-${highlight}`);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [highlight, comments.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const post = async ({ body, files, parentId = null }) => {
    try {
      await save.mutateAsync({ body, files, parentId, taskId, mentions: mentionedIn(body, members) });
      setReplyTo(null);
    } catch (err) {
      toast(`Couldn't post: ${err.message}`, "error");
      throw err;
    }
  };

  const react = (commentId, emoji) => {
    const mine = reactionsBy.get(commentId)?.get(emoji)?.includes(me.id);
    toggle.mutate({ commentId, emoji, on: !mine }, { onError: (err) => toast(`Couldn't react: ${err.message}`, "error") });
  };

  const renderComment = (c, isReply) => {
    const author = memberById.get(c.author_id);
    const mine = c.author_id === me.id;
    const mentioned = (c.mentions?.length ? c.mentions : mentionedIn(c.body, members)).map((id) => memberById.get(id)).filter(Boolean);
    const reactions = reactionsBy.get(c.id);
    return (
      <div
        key={c.id}
        id={`comment-${c.id}`}
        className={`group flex gap-3 rounded-xl transition-colors ${highlight === c.id ? "bg-accent-soft p-2 -m-2" : ""}`}
      >
        <Avatar name={author?.name ?? "Former member"} src={author?.avatar_url} size={isReply ? 26 : 30} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-medium">{author?.name ?? "Former member"}</span>
            <time dateTime={c.created_at} title={new Date(c.created_at).toLocaleString()} className="text-xs text-faint">
              {timeAgo(c.created_at)}
            </time>
            {c.edited_at && <span className="text-xs text-faint" title={`Edited ${new Date(c.edited_at).toLocaleString()}`}>(edited)</span>}
            {editingId !== c.id && (
              <span className="ml-auto flex gap-2 text-xs text-muted opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                {extras && (
                  <button
                    onClick={() => setReplyTo({ parentId: isReply ? c.parent_id : c.id, prefill: isReply && !mine && author ? `@${author.name} ` : "" })}
                    className="hover:text-ink"
                  >Reply</button>
                )}
                {mine && <button onClick={() => setEditingId(c.id)} className="hover:text-ink">Edit</button>}
                {(mine || isAdmin) && <button onClick={() => setDeleting(c)} className="hover:text-danger">Delete</button>}
              </span>
            )}
          </p>
          {editingId === c.id ? (
            <Composer
              initial={c.body}
              members={members}
              submitLabel="Save"
              allowEmpty={(c.attachments ?? []).length > 0}
              onCancel={() => setEditingId(null)}
              onSubmit={async ({ body }) => {
                try {
                  await save.mutateAsync({ id: c.id, body, mentions: mentionedIn(body, members) });
                  setEditingId(null);
                } catch (err) {
                  toast(`Couldn't save: ${err.message}`, "error");
                  throw err;
                }
              }}
            />
          ) : (
            c.body && <p className="mt-0.5 whitespace-pre-wrap break-words"><RichText text={c.body} mentioned={mentioned} meId={me.id} /></p>
          )}

          {(c.attachments ?? []).length > 0 && <Attachments files={c.attachments} previews={previews} />}

          {extras && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {[...(reactions ?? new Map())].map(([emoji, who]) => {
                const on = who.includes(me.id);
                const names = who.map((id) => (id === me.id ? "You" : memberById.get(id)?.name.split(" ")[0] ?? "Someone"));
                return (
                  <button
                    key={emoji}
                    onClick={() => react(c.id, emoji)}
                    title={`${names.join(", ")} reacted ${emoji}`}
                    aria-pressed={on}
                    aria-label={`${emoji} ${who.length}${on ? ", you reacted" : ""}`}
                    className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs transition ${on ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface hover:border-accent"}`}
                  >
                    <span>{emoji}</span><span className="font-medium">{who.length}</span>
                  </button>
                );
              })}
              <ReactionPicker onPick={(emoji) => react(c.id, emoji)} hasAny={Boolean(reactions?.size)} />
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div>
      {comments.length === 0 && emptyText && <p className="mb-3 text-sm text-muted">{emptyText}</p>}
      <ul className="space-y-5">
        {top.map((c) => {
          const replies = repliesOf.get(c.id) ?? [];
          const replying = replyTo?.parentId === c.id;
          return (
            <li key={c.id}>
              {renderComment(c, false)}
              {(replies.length > 0 || replying) && (
                <div className="mt-3 ml-[42px] space-y-3 border-l-2 border-line pl-3">
                  {replies.map((r) => renderComment(r, true))}
                  {replying && (
                    <Composer
                      key={`reply-${c.id}-${replyTo.prefill}`}
                      initial={replyTo.prefill}
                      members={members}
                      placeholder={`Reply to ${memberById.get(c.author_id)?.name.split(" ")[0] ?? "this comment"}…`}
                      submitLabel="Reply"
                      allowFiles
                      autoFocus
                      onCancel={() => setReplyTo(null)}
                      onSubmit={({ body, files }) => post({ body, files, parentId: c.id })}
                    />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div className={comments.length ? "mt-5" : ""}>
        <Composer placeholder={placeholder} members={members} withAvatar={me} allowFiles={extras} onSubmit={post} />
      </div>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          try { await remove.mutateAsync(deleting.id); } catch (err) { toast(`Couldn't delete: ${err.message}`, "error"); }
          setDeleting(null);
        }}
        title="Delete comment?"
      >
        {repliesOf.get(deleting?.id)?.length
          ? `This comment, its ${repliesOf.get(deleting.id).length === 1 ? "reply" : `${repliesOf.get(deleting.id).length} replies`} and any attached files will be permanently deleted.`
          : "This comment and any attached files will be permanently deleted."}
      </ConfirmDialog>
    </div>
  );
}

function ReactionPicker({ onPick, hasAny }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <span ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Add reaction"
        title="Add reaction"
        aria-expanded={open}
        className={`inline-flex size-6 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-ink ${hasAny || open ? "" : "sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"}`}
      >
        <SmileIcon className="size-4" />
      </button>
      {open && (
        <span role="menu" className="glass absolute bottom-full left-0 z-20 mb-1 flex gap-0.5 rounded-full p-1 shadow-lg">
          {COMMENT_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              role="menuitem"
              aria-label={`React ${emoji}`}
              onClick={() => { onPick(emoji); setOpen(false); }}
              className="flex size-8 items-center justify-center rounded-full text-base transition hover:scale-110 hover:bg-surface-2"
            >{emoji}</button>
          ))}
        </span>
      )}
    </span>
  );
}

function Attachments({ files, previews }) {
  async function open(file) {
    try {
      window.location.assign(await fileDownloadUrl(file));
    } catch (err) {
      toast(`Couldn't download: ${err.message}`, "error");
    }
  }
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {files.map((f) =>
        previews[f.path] ? (
          <a key={f.path} href={previews[f.path]} target="_blank" rel="noopener noreferrer" title={f.name} className="block overflow-hidden rounded-lg border border-line">
            <img src={previews[f.path]} alt={f.name} className="h-24 max-w-[180px] object-cover" />
          </a>
        ) : (
          <button
            key={f.path}
            onClick={() => open(f)}
            title={`Download ${f.name}`}
            aria-label={`Download ${f.name}`}
            className="flex max-w-[240px] items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-left transition hover:border-accent"
          >
            <FileIcon className="size-4 shrink-0 text-muted" />
            <span className="min-w-0">
              <span className="block truncate text-xs font-medium">{f.name}</span>
              <span className="block text-[11px] text-muted">{formatBytes(f.size)}</span>
            </span>
          </button>
        ),
      )}
    </div>
  );
}

/** The text before the caret, if it ends in an @mention being typed ("@Eni"). */
function mentionQuery(text, caret) {
  const m = text.slice(0, caret).match(/(^|\s)@([^\s@]{0,30})$/);
  return m ? { query: m[2], start: caret - m[2].length - 1 } : null;
}

function Composer({
  initial = "", placeholder, submitLabel = "Post", onSubmit, onCancel, withAvatar, members = [], allowFiles = false,
  allowEmpty = false, autoFocus = false,
}) {
  const { me } = useAuth();
  const [body, setBody] = useState(initial);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [mention, setMention] = useState(null); // { query, start }
  const [active, setActive] = useState(0);
  const textRef = useRef(null);
  const fileRef = useRef(null);
  const caretRef = useRef(null);

  useEffect(() => {
    if (!autoFocus || !textRef.current) return;
    const el = textRef.current;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus]);

  const matches = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    return members
      .filter((m) => m.id !== me.id && m.name)
      .filter((m) => !q || m.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) || m.name.toLowerCase().startsWith(q))
      .slice(0, 6);
  }, [mention, members, me.id]);

  function track(e) {
    const el = e.target;
    setMention(mentionQuery(el.value, el.selectionStart ?? el.value.length));
    setActive(0);
  }

  function pick(m) {
    const el = textRef.current;
    const caret = el.selectionStart ?? body.length;
    const next = `${body.slice(0, mention.start)}@${m.name} ${body.slice(caret)}`;
    setBody(next);
    setMention(null);
    caretRef.current = mention.start + m.name.length + 2; // placed right after the new text renders
  }

  useLayoutEffect(() => {
    const pos = caretRef.current;
    if (pos == null || !textRef.current) return;
    caretRef.current = null;
    textRef.current.focus();
    textRef.current.setSelectionRange(pos, pos);
  }, [body]);

  function addFiles(list) {
    const picked = [...list].filter((f) => {
      if (f.size <= MAX_FILE_MB * 1024 * 1024) return true;
      toast(`"${f.name}" is larger than ${MAX_FILE_MB} MB.`, "error");
      return false;
    });
    if (picked.length) setFiles((fs) => [...fs, ...picked].slice(0, 10));
  }

  async function submit(e) {
    e?.preventDefault();
    const text = body.trim();
    if ((!text && !files.length && !allowEmpty) || busy) return;
    setBusy(true);
    try {
      await onSubmit({ body: text, files });
      if (!onCancel) { setBody(""); setFiles([]); }
    } catch {
      // shown as a toast; keep the text so nothing is lost
    } finally {
      setBusy(false);
    }
  }

  const canSend = Boolean(body.trim() || files.length || allowEmpty);

  return (
    <form onSubmit={submit} className="mt-1 flex gap-3">
      {withAvatar && <Avatar name={withAvatar.name} src={withAvatar.avatar_url} size={30} />}
      <div
        className="relative min-w-0 flex-1 rounded-lg border border-line bg-surface focus-within:border-accent"
        onDragOver={allowFiles ? (e) => e.preventDefault() : undefined}
        onDrop={allowFiles ? (e) => { e.preventDefault(); addFiles(e.dataTransfer.files); } : undefined}
      >
        {mention && matches.length > 0 && (
          <ul role="listbox" aria-label="Mention a teammate" className="glass absolute bottom-full left-0 z-30 mb-1 w-64 overflow-hidden rounded-xl p-1 shadow-lg">
            {matches.map((m, i) => (
              <li key={m.id} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseDown={(e) => { e.preventDefault(); pick(m); }}
                  onMouseEnter={() => setActive(i)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${i === active ? "bg-accent-soft" : ""}`}
                >
                  <Avatar name={m.name} src={m.avatar_url} size={22} />
                  <span className="min-w-0 flex-1 truncate font-medium">{m.name}</span>
                  {m.job_title && <span className="truncate text-[11px] text-muted">{m.job_title}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={textRef}
          value={body}
          onChange={(e) => { setBody(e.target.value); track(e); }}
          onClick={track}
          onBlur={() => setTimeout(() => setMention(null), 120)}
          onPaste={allowFiles ? (e) => { if (e.clipboardData.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); } } : undefined}
          onKeyDown={(e) => {
            if (mention && matches.length) {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % matches.length); return; }
              if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + matches.length) % matches.length); return; }
              if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pick(matches[active]); return; }
              if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setMention(null); return; }
            }
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
            if (e.key === "Escape" && onCancel) { e.stopPropagation(); onCancel(); }
          }}
          placeholder={placeholder ?? "Edit comment"}
          aria-label={placeholder ?? "Edit comment"}
          rows={body.includes("\n") || body.length > 80 ? 3 : 1}
          className="block w-full resize-none bg-transparent px-3 py-2 placeholder:text-faint focus:outline-none"
        />
        {files.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-3 pb-2">
            {files.map((f, i) => (
              <span key={`${f.name}-${i}`} className="inline-flex max-w-[220px] items-center gap-1.5 rounded-md bg-surface-2 py-1 pr-1 pl-2 text-xs">
                <FileIcon className="size-3.5 shrink-0 text-muted" />
                <span className="truncate">{f.name}</span>
                <button type="button" onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`} className="rounded p-0.5 text-muted hover:text-danger">
                  <CloseIcon className="size-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        {(canSend || onCancel || allowFiles) && (
          <div className="flex items-center justify-end gap-2 border-t border-line px-2 py-1.5">
            {allowFiles && (
              <>
                <button type="button" onClick={() => fileRef.current.click()} className="act-btn !size-7" aria-label="Attach files" title={`Attach files (up to ${MAX_FILE_MB} MB each)`}>
                  <PaperclipIcon className="ic sm" />
                </button>
                <input ref={fileRef} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
              </>
            )}
            <span className="mr-auto hidden pl-1 text-xs text-faint sm:inline">@ to mention · Ctrl + Enter to send</span>
            {onCancel && <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
            <Button type="submit" size="sm" loading={busy} disabled={!canSend}>
              {!onCancel && <SendIcon className="size-3.5" />}{submitLabel === "Reply" && <ReplyIcon className="size-3.5" />}{submitLabel}
            </Button>
          </div>
        )}
      </div>
    </form>
  );
}
