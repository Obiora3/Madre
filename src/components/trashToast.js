import { toast } from "./toast.jsx";
import { restoreFromTrash } from "../lib/queries.js";

/** "Project moved to Trash" with an Undo button (or "Project deleted" before the Trash update). */
export function toastTrashed(queryClient, kind, id, result, label) {
  if (!result?.trashed) return toast(`${label} deleted`);
  toast(`${label} moved to Trash`, "info", {
    undo: async () => {
      try {
        await restoreFromTrash(queryClient, kind, id);
        toast(`${label} restored`);
      } catch (err) {
        toast(`Couldn't restore: ${err.message}`, "error");
      }
    },
  });
}
