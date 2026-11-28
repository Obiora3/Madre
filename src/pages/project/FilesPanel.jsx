import { useRef, useState } from "react";
import { Button, ErrorText, Spinner } from "../../components/ui.jsx";
import { ConfirmDialog } from "../../components/controls.jsx";
import { DownloadIcon, FileIcon, TrashIcon, UploadIcon } from "../../components/icons.jsx";
import { toast } from "../../components/toast.jsx";
import { formatBytes, timeAgo } from "../../lib/format.js";
import {
  MAX_FILE_MB, fileDownloadUrl, useDeleteFile, useFiles, useImagePreviews, useUploadFile,
} from "../../lib/queries.js";

export function FilesPanel({ projectId }) {
  const filesQuery = useFiles(projectId);
  const previews = useImagePreviews(projectId, filesQuery.data).data ?? {};
  const upload = useUploadFile(projectId);
  const remove = useDeleteFile(projectId);
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState([]); // names in flight
  const [dragOver, setDragOver] = useState(false);
  const [deleting, setDeleting] = useState(null);

  async function uploadAll(fileList) {
    const files = [...fileList];
    if (!files.length) return;
    setUploading((u) => [...u, ...files.map((f) => f.name)]);
    let ok = 0;
    for (const file of files) {
      try {
        await upload.mutateAsync(file);
        ok++;
      } catch {
        // each failure is shown as a toast
      } finally {
        setUploading((u) => { const i = u.indexOf(file.name); return u.filter((_, j) => j !== i); });
      }
    }
    if (ok) toast(ok === 1 ? "File uploaded" : `${ok} files uploaded`);
  }

  async function download(file) {
    try {
      window.location.assign(await fileDownloadUrl(file));
    } catch (err) {
      toast(`Couldn't download: ${err.message}`, "error");
    }
  }

  const files = filesQuery.data ?? [];

  return (
    <div>
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); uploadAll(e.dataTransfer.files); }}
        className={`mb-4 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition ${
          dragOver ? "border-accent bg-accent-soft" : "border-line"
        }`}
      >
        <UploadIcon className="size-6 text-faint" />
        <p className="text-muted">
          <span className="hidden sm:inline">Drag files here, or </span>
          <button onClick={() => inputRef.current.click()} className="font-medium text-accent hover:underline">
            <span className="sm:hidden">Choose files</span><span className="hidden sm:inline">choose files</span>
          </button>
        </p>
        <p className="text-xs text-faint">Up to {MAX_FILE_MB} MB each. Only your team can see them.</p>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => { uploadAll(e.target.files); e.target.value = ""; }}
        />
      </div>

      {filesQuery.isPending ? (
        <div className="flex justify-center py-8 text-muted"><Spinner /></div>
      ) : filesQuery.error ? (
        <ErrorText error={filesQuery.error} />
      ) : files.length === 0 && uploading.length === 0 ? (
        <p className="text-center text-sm text-muted">No files yet. Briefs, artwork and contracts for this project belong here.</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {uploading.map((name, i) => (
            <li key={`up-${i}`} className="flex items-center gap-3 px-3 py-2.5 text-muted">
              <span className="flex size-10 items-center justify-center"><Spinner className="size-4" /></span>
              <span className="truncate">Uploading {name}…</span>
            </li>
          ))}
          {files.map((f) => (
            <li key={f.path} className="flex items-center gap-3 px-3 py-2">
              {previews[f.path] ? (
                <img src={previews[f.path]} alt="" className="size-10 shrink-0 rounded-md border border-line object-cover" />
              ) : (
                <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-surface-2 text-muted">
                  <FileIcon className="size-5" />
                </span>
              )}
              <button onClick={() => download(f)} className="min-w-0 flex-1 text-left">
                <span className="block truncate font-medium hover:text-accent">{f.name}</span>
                <span className="block text-xs text-muted">{formatBytes(f.size)} · {timeAgo(f.createdAt)}</span>
              </button>
              <Button variant="ghost" size="sm" onClick={() => download(f)} aria-label={`Download ${f.name}`} title="Download">
                <DownloadIcon className="size-4" />
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setDeleting(f)} aria-label={`Delete ${f.name}`} title="Delete" className="hover:text-danger">
                <TrashIcon className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        busy={remove.isPending}
        onConfirm={async () => {
          try { await remove.mutateAsync(deleting); toast("File deleted"); } catch { /* toast */ }
          setDeleting(null);
        }}
        title="Delete file?"
      >
        “{deleting?.name}” will be permanently deleted for everyone.
      </ConfirmDialog>
    </div>
  );
}
