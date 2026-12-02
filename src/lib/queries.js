// Server data hooks (TanStack Query). Row-level security already limits every
// query to the signed-in member's workspace; inserts must still set workspace_id.
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase, unwrap } from "./supabase.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { alertsForTaskSave, notifyComment } from "./alerts.js";
import { toast } from "../components/toast.jsx";

/** Completing a repeating task makes the database add the next one: say so. */
function noteRecurring(before, row) {
  if (row?.recurrence && row.status === "done" && before && before.status !== "done") {
    toast("Done. The next one is added to the list with its new due date.");
  }
}

export const keys = {
  members: ["members"],
  clients: ["clients"],
  projects: ["projects"],
  tasks: (projectId) => ["tasks", projectId],
  comments: (projectId) => ["comments", projectId],
  files: (projectId) => ["files", projectId],
  activity: (projectId) => ["activity", projectId],
  myTasks: ["my-tasks"],
};

export const FILES_BUCKET = "project-files";
export const MAX_FILE_MB = 50; // Supabase's default per-file limit

// Every view that shows tasks (project lists, Tasks board, Home, week chart, progress, activity).
export function invalidateTaskViews(queryClient) {
  for (const key of [["tasks"], keys.myTasks, ["my-day"], ["completed"], keys.projects, ["activity"]]) {
    queryClient.invalidateQueries({ queryKey: key });
  }
}

// ── reads ────────────────────────────────────────────────────────────────────

export function useMembers() {
  const { workspace } = useAuth();
  return useQuery({
    queryKey: keys.members,
    queryFn: () =>
      unwrap(
        supabase.from("members").select("id, name, email, avatar_url, job_title, role")
          .eq("workspace_id", workspace.id).order("name"),
      ),
  });
}

export function useClients() {
  return useQuery({
    queryKey: keys.clients,
    queryFn: () => unwrap(supabase.from("clients").select("*").order("name")),
  });
}

/** The signed-in member's open tasks across every project, soonest due first. */
export function useMyTasks() {
  const { me } = useAuth();
  return useQuery({
    queryKey: keys.myTasks,
    queryFn: () =>
      unwrap(
        supabase.from("tasks").select("*").eq("assignee_id", me.id).neq("status", "done")
          .order("due_date", { ascending: true, nullsFirst: false }).order("created_at"),
      ),
  });
}

/** Latest activity across the whole workspace (Home feed). */
export function useWorkspaceActivity(limit = 25) {
  return useQuery({
    queryKey: ["activity", "workspace", limit],
    refetchInterval: 60_000,
    queryFn: () => unwrap(supabase.from("activity").select("*").order("created_at", { ascending: false }).limit(limit)),
  });
}

/** Update a task from outside its project page (e.g. ticking it off on Home). */
export function useUpdateTask() {
  const queryClient = useQueryClient();
  const { me } = useAuth();
  return useMutation({
    mutationFn: ({ id, ...fields }) => unwrap(supabase.from("tasks").update(fields).eq("id", id).select().single()),
    onMutate: async ({ id, ...fields }) => {
      await queryClient.cancelQueries({ queryKey: keys.myTasks });
      const before = queryClient.getQueryData(keys.myTasks)?.find((t) => t.id === id);
      return { before, rollback: optimisticPatch(queryClient, keys.myTasks, id, fields) };
    },
    onSuccess: (row, _vars, ctx) => { alertsForTaskSave(ctx?.before, row, me.id); noteRecurring(ctx?.before, row); },
    onError: (_err, _vars, ctx) => ctx?.rollback?.(),
    onSettled: () => invalidateTaskViews(queryClient),
  });
}

// ── clients ──────────────────────────────────────────────────────────────────

export function useSaveClient() {
  const queryClient = useQueryClient();
  const { workspace } = useAuth();
  return useMutation({
    mutationFn: ({ id, ...fields }) =>
      id
        ? unwrap(supabase.from("clients").update(fields).eq("id", id).select().single())
        : unwrap(supabase.from("clients").insert({ ...fields, workspace_id: workspace.id }).select().single()),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.clients }),
  });
}

export function useDeleteClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => moveToTrash("client", "clients", id),
    onSuccess: (_data, id) => queryClient.setQueryData(keys.clients, (rows) => rows?.filter((c) => c.id !== id)),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: keys.clients });
      queryClient.invalidateQueries({ queryKey: keys.projects }); // their projects lose the client
      queryClient.invalidateQueries({ queryKey: ["trash"] });
    },
  });
}

// ── profile, team and workspace ──────────────────────────────────────────────

/** Edit your own member row (name, job title, WhatsApp, alert choices). */
export function useUpdateProfile() {
  const queryClient = useQueryClient();
  const { me, refreshMe } = useAuth();
  return useMutation({
    mutationFn: (fields) => unwrap(supabase.from("members").update(fields).eq("id", me.id).select().single()),
    onSettled: () => {
      refreshMe();
      queryClient.invalidateQueries({ queryKey: keys.members });
    },
  });
}

export function useUpdateWorkspace() {
  const { workspace, refreshMe } = useAuth();
  return useMutation({
    mutationFn: (fields) => unwrap(supabase.from("workspaces").update(fields).eq("id", workspace.id).select().single()),
    onSettled: () => refreshMe(),
  });
}

/** Admin actions on teammates go through database functions that enforce the rules. */
export function useSetMemberRole() {
  const queryClient = useQueryClient();
  const { refreshMe } = useAuth();
  return useMutation({
    mutationFn: ({ memberId, role }) => unwrap(supabase.rpc("set_member_role", { p_member: memberId, p_role: role })),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: keys.members });
      refreshMe(); // in case you changed your own role
    },
  });
}

export function useRemoveMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (memberId) => unwrap(supabase.rpc("remove_member", { p_member: memberId })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.members }),
  });
}

/** All projects, each with its tasks' statuses for progress counts. */
export function useProjects() {
  return useQuery({
    queryKey: keys.projects,
    queryFn: () =>
      unwrap(supabase.from("projects").select("*, tasks(status)").order("due_date", { ascending: true, nullsFirst: false })),
  });
}

/** One project, read from the projects list so edits stay in sync everywhere. */
export function useProject(projectId) {
  const query = useProjects();
  return { ...query, data: query.data?.find((p) => p.id === projectId) ?? null };
}

export function useTasks(projectId) {
  return useQuery({
    queryKey: keys.tasks(projectId),
    enabled: Boolean(projectId),
    queryFn: () =>
      unwrap(supabase.from("tasks").select("*").eq("project_id", projectId).order("position").order("created_at")),
  });
}

/** Lookup map { id → row } for members or clients. */
export function useLookup(query) {
  return useMemo(() => new Map((query.data ?? []).map((row) => [row.id, row])), [query.data]);
}

// ── writes ───────────────────────────────────────────────────────────────────

// Applies a patch to cached rows straight away and rolls back if the save fails.
function optimisticPatch(queryClient, key, id, patch) {
  const previous = queryClient.getQueryData(key);
  queryClient.setQueryData(key, (rows) => rows?.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  return () => queryClient.setQueryData(key, previous);
}

export function useSaveProject() {
  const queryClient = useQueryClient();
  const { me, workspace } = useAuth();
  return useMutation({
    mutationFn: ({ id, ...fields }) =>
      id
        ? unwrap(supabase.from("projects").update(fields).eq("id", id).select().single())
        : unwrap(
            supabase.from("projects")
              .insert({ ...fields, workspace_id: workspace.id, created_by: me.id })
              .select().single(),
          ),
    onMutate: async ({ id, ...fields }) => {
      if (!id) return {};
      await queryClient.cancelQueries({ queryKey: keys.projects });
      return { rollback: optimisticPatch(queryClient, keys.projects, id, fields) };
    },
    onError: (_err, _vars, ctx) => ctx?.rollback?.(),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: keys.projects });
      queryClient.invalidateQueries({ queryKey: ["activity"] }); // written by a trigger
    },
  });
}

export function useDeleteProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => moveToTrash("project", "projects", id),
    onSuccess: (_data, id) => {
      queryClient.setQueryData(keys.projects, (rows) => rows?.filter((p) => p.id !== id));
      queryClient.removeQueries({ queryKey: keys.tasks(id) });
    },
    onSettled: () => { invalidateTaskViews(queryClient); queryClient.invalidateQueries({ queryKey: ["trash"] }); },
  });
}

export function useSaveTask(projectId) {
  const queryClient = useQueryClient();
  const { me, workspace } = useAuth();
  const key = keys.tasks(projectId);
  return useMutation({
    mutationFn: ({ id, ...fields }) =>
      id
        ? unwrap(supabase.from("tasks").update(fields).eq("id", id).select().single())
        : unwrap(
            supabase.from("tasks")
              .insert({ ...fields, project_id: projectId, workspace_id: workspace.id, created_by: me.id })
              .select().single(),
          ),
    onMutate: async ({ id, ...fields }) => {
      if (!id) return {};
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData(key)?.find((t) => t.id === id);
      return { before, rollback: optimisticPatch(queryClient, key, id, fields) };
    },
    onSuccess: (row, { id }, ctx) => {
      if (!id) queryClient.setQueryData(key, (rows) => [...(rows ?? []), row]);
      alertsForTaskSave(ctx?.before, row, me.id); // email/WhatsApp to the assignee or project owner
      noteRecurring(ctx?.before, row);
    },
    onError: (_err, _vars, ctx) => ctx?.rollback?.(),
    onSettled: () => invalidateTaskViews(queryClient),
  });
}

export function useDeleteTask(projectId) {
  const queryClient = useQueryClient();
  const key = keys.tasks(projectId);
  return useMutation({
    mutationFn: (id) => moveToTrash("task", "tasks", id),
    onSuccess: (_data, id) => queryClient.setQueryData(key, (rows) => rows?.filter((t) => t.id !== id)),
    onSettled: () => { invalidateTaskViews(queryClient); queryClient.invalidateQueries({ queryKey: ["trash"] }); },
  });
}

// ── comments ─────────────────────────────────────────────────────────────────

/** Every comment on a project, oldest first: project-level ones and those on its tasks. */
export function useComments(projectId) {
  return useQuery({
    queryKey: keys.comments(projectId),
    enabled: Boolean(projectId),
    refetchInterval: 30_000, // teammates' new comments appear without a refresh
    queryFn: () =>
      unwrap(supabase.from("comments").select("*").eq("project_id", projectId).order("created_at")),
  });
}

// Comments gained replies, mentions and attachments in the 20261207 migration. Before it is applied
// those columns don't exist, so saves fall back to the plain comment.
const isMissingColumn = (err) => /parent_id|mentions|attachments|column .* does not exist|schema cache/i.test(err?.message ?? "");

/** Uploads comment attachments to <workspace>/<project>/comments/ (kept out of the Files tab list). */
async function uploadCommentFiles(workspaceId, projectId, files) {
  const uploaded = [];
  try {
    for (const file of files) {
      if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`"${file.name}" is larger than ${MAX_FILE_MB} MB.`);
      const safe = file.name.replace(/[^\w.\- ()]+/g, "_") || "file";
      const path = `${workspaceId}/${projectId}/comments/${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${safe}`;
      await unwrap(storage().upload(path, file, { contentType: file.type || undefined }));
      uploaded.push({ path, name: file.name, size: file.size, type: file.type || "" });
    }
  } catch (err) {
    if (uploaded.length) await storage().remove(uploaded.map((f) => f.path));
    throw err;
  }
  return uploaded;
}

/**
 * Posts or edits a comment. New: { body, taskId, parentId, mentions, files }. Edit: { id, body, mentions }.
 * Afterwards the server emails anyone newly mentioned, replied to, or assigned to the task.
 */
export function useSaveComment(projectId) {
  const queryClient = useQueryClient();
  const { me, workspace } = useAuth();
  const key = keys.comments(projectId);
  return useMutation({
    mutationFn: async ({ id, body, taskId = null, parentId = null, mentions = [], files = [] }) => {
      if (id) {
        let row;
        try {
          row = await unwrap(supabase.from("comments").update({ body, mentions }).eq("id", id).select().single());
        } catch (err) {
          if (!isMissingColumn(err)) throw err;
          row = await unwrap(supabase.from("comments").update({ body }).eq("id", id).select().single());
        }
        if (mentions.length) notifyComment(row.id);
        return row;
      }
      const attachments = files.length ? await uploadCommentFiles(workspace.id, projectId, files) : [];
      const base = { body, task_id: taskId, project_id: projectId, workspace_id: workspace.id, author_id: me.id };
      let row;
      try {
        row = await unwrap(supabase.from("comments").insert({ ...base, parent_id: parentId, mentions, attachments }).select().single());
      } catch (err) {
        if (attachments.length) await storage().remove(attachments.map((f) => f.path));
        if (!isMissingColumn(err) || attachments.length || parentId) throw err;
        row = await unwrap(supabase.from("comments").insert(base).select().single());
      }
      notifyComment(row.id);
      return row;
    },
    onSuccess: (row, { id }) =>
      queryClient.setQueryData(key, (rows = []) => (id ? rows.map((c) => (c.id === id ? row : c)) : [...rows, row])),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: keys.activity(projectId) });
      queryClient.invalidateQueries({ queryKey: ["tasks", "all"] }); // comment counts on board cards
    },
  });
}

export function useDeleteComment(projectId) {
  const queryClient = useQueryClient();
  const key = keys.comments(projectId);
  return useMutation({
    mutationFn: async (id) => {
      // Replies go with their comment (cascade), so their attachments go too.
      const rows = queryClient.getQueryData(key) ?? [];
      const doomed = rows.filter((c) => c.id === id || c.parent_id === id);
      await unwrap(supabase.from("comments").delete().eq("id", id));
      const paths = doomed.flatMap((c) => (c.attachments ?? []).map((f) => f.path));
      if (paths.length) await storage().remove(paths); // best effort
    },
    onSuccess: (_data, id) => queryClient.setQueryData(key, (rows) => rows?.filter((c) => c.id !== id && c.parent_id !== id)),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: ["tasks", "all"] }); // comment counts on board cards
    },
  });
}

export const COMMENT_REACTIONS = ["👍", "❤️", "🎉", "👀", "✅", "😂"];

/**
 * Reactions on a project's comments. null when the 20261207 migration isn't applied: the thread then
 * hides reactions, replies and attachments. Lives under the comments key, so it refreshes with them.
 */
export function useCommentReactions(projectId) {
  return useQuery({
    queryKey: [...keys.comments(projectId), "reactions"],
    enabled: Boolean(projectId),
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("comment_reactions").select("comment_id, member_id, emoji").eq("project_id", projectId);
      if (error) {
        if (/comment_reactions|does not exist|schema cache/i.test(error.message)) return null;
        throw error;
      }
      return data;
    },
  });
}

export function useToggleReaction(projectId) {
  const queryClient = useQueryClient();
  const { me, workspace } = useAuth();
  const key = [...keys.comments(projectId), "reactions"];
  return useMutation({
    // Quick clicks must reach the server in order, or an add can land before the remove before it.
    scope: { id: `reactions-${projectId}` },
    mutationKey: key,
    mutationFn: ({ commentId, emoji, on }) =>
      on
        ? unwrap(supabase.from("comment_reactions").upsert(
          { comment_id: commentId, emoji, member_id: me.id, project_id: projectId, workspace_id: workspace.id },
          { onConflict: "comment_id,member_id,emoji", ignoreDuplicates: true },
        ))
        : unwrap(supabase.from("comment_reactions").delete().match({ comment_id: commentId, emoji, member_id: me.id })),
    onMutate: async ({ commentId, emoji, on }) => {
      // A refetch still in flight would bring back the state from before this click.
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData(key);
      queryClient.setQueryData(key, (rows = []) =>
        on ? [...rows, { comment_id: commentId, member_id: me.id, emoji }]
          : rows.filter((r) => !(r.comment_id === commentId && r.emoji === emoji && r.member_id === me.id)));
      return { previous };
    },
    onError: (_err, _vars, ctx) => queryClient.setQueryData(key, ctx?.previous),
    onSettled: () => {
      // Refetch once the last queued click is done, not after each one.
      if (queryClient.isMutating({ mutationKey: key }) <= 1) queryClient.invalidateQueries({ queryKey: key });
    },
  });
}

/** Signed preview links for image attachments on comments. */
export function useAttachmentPreviews(paths) {
  return useQuery({
    queryKey: ["attachment-previews", paths.join("|")],
    enabled: paths.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const data = await unwrap(storage().createSignedUrls(paths, 3600));
      return Object.fromEntries(data.filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
    },
  });
}

// ── activity ─────────────────────────────────────────────────────────────────

export function useActivity(projectId) {
  return useQuery({
    queryKey: keys.activity(projectId),
    enabled: Boolean(projectId),
    refetchInterval: 60_000,
    queryFn: () =>
      unwrap(
        supabase.from("activity").select("*").eq("project_id", projectId).neq("kind", "comment_mention")
          .order("created_at", { ascending: false }).limit(200),
      ),
  });
}

// ── files: Supabase Storage at <workspace_id>/<project_id>/<timestamp>-<name> ─

const storage = () => supabase.storage.from(FILES_BUCKET);

/** The name a file was uploaded with (the stored name has a timestamp prefix). */
export const displayName = (storedName) => storedName.replace(/^\d+-/, "");

export function useFiles(projectId) {
  const { workspace } = useAuth();
  return useQuery({
    queryKey: keys.files(projectId),
    enabled: Boolean(projectId),
    queryFn: async () => {
      const folder = `${workspace.id}/${projectId}`;
      const items = await unwrap(storage().list(folder, { limit: 1000, sortBy: { column: "created_at", order: "desc" } }));
      return items
        .filter((f) => f.id && f.name !== ".emptyFolderPlaceholder")
        .map((f) => ({
          path: `${folder}/${f.name}`,
          name: displayName(f.name),
          size: f.metadata?.size ?? 0,
          type: f.metadata?.mimetype ?? "",
          createdAt: f.created_at,
        }));
    },
  });
}

// Activity logging is best-effort: if its migration isn't applied yet, files still work.
async function logFileActivity(projectId, kind, name) {
  const { error } = await supabase.rpc("log_file_activity", { p_project: projectId, p_kind: kind, p_name: name });
  if (error) console.warn("File activity not logged:", error.message);
}

export function useUploadFile(projectId) {
  const queryClient = useQueryClient();
  const { workspace } = useAuth();
  return useMutation({
    mutationFn: async (file) => {
      if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`"${file.name}" is larger than ${MAX_FILE_MB} MB.`);
      // Storage keys reject some characters; keep the name readable otherwise.
      const safe = file.name.replace(/[^\w.\- ()]+/g, "_");
      const path = `${workspace.id}/${projectId}/${Date.now()}-${safe}`;
      await unwrap(storage().upload(path, file, { contentType: file.type || undefined }));
      await logFileActivity(projectId, "file_uploaded", safe);
      return path;
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: keys.files(projectId) });
      queryClient.invalidateQueries({ queryKey: keys.activity(projectId) });
    },
  });
}

export function useDeleteFile(projectId) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file) => {
      await unwrap(storage().remove([file.path]));
      await logFileActivity(projectId, "file_deleted", file.name);
    },
    onSuccess: (_data, file) =>
      queryClient.setQueryData(keys.files(projectId), (rows) => rows?.filter((f) => f.path !== file.path)),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: keys.files(projectId) });
      queryClient.invalidateQueries({ queryKey: keys.activity(projectId) });
    },
  });
}

/** Short-lived signed link that downloads with the original name. */
export async function fileDownloadUrl(file) {
  const { data, error } = await storage().createSignedUrl(file.path, 300, { download: file.name });
  if (error) throw error;
  return data.signedUrl;
}

/** Signed preview links for image files, refetched well before they expire. */
export function useImagePreviews(projectId, files) {
  const images = (files ?? []).filter((f) => f.type.startsWith("image/"));
  return useQuery({
    queryKey: ["file-previews", projectId, images.map((f) => f.path).join("|")],
    enabled: images.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const data = await unwrap(storage().createSignedUrls(images.map((f) => f.path), 3600));
      return Object.fromEntries(data.filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
    },
  });
}

// ── V3: workspace-wide tasks, my day, meetings ───────────────────────────────

export const startOfTodayISO = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };

/** Every task in the workspace with its comment count (Tasks board, search). */
export function useAllTasks() {
  return useQuery({
    queryKey: ["tasks", "all"],
    refetchInterval: 30_000, // teammates' moves appear without a refresh (Realtime arrives in phase 4)
    queryFn: () =>
      unwrap(supabase.from("tasks").select("*, comments(count)").order("position").order("created_at")),
  });
}

/** My tasks due today or late, plus the ones I finished today (Home's My tasks and rings). */
export function useMyDay() {
  const { me } = useAuth();
  const since = startOfTodayISO();
  return useQuery({
    queryKey: ["my-day", since],
    queryFn: () =>
      unwrap(
        supabase.from("tasks").select("*").eq("assignee_id", me.id)
          .or(`status.neq.done,completed_at.gte.${since}`)
          .order("due_date", { ascending: true, nullsFirst: false }),
      ),
  });
}

/** Completion times of tasks finished since a moment (This week chart). */
export function useCompletedSince(sinceISO) {
  return useQuery({
    queryKey: ["completed", sinceISO],
    queryFn: () => unwrap(supabase.from("tasks").select("id, completed_at").gte("completed_at", sinceISO)),
  });
}

const missingTable = (error) => /does not exist|schema cache/i.test(error?.message ?? "");

/**
 * Meetings between two moments that I'm invited to or created. Returns [] (not an error)
 * until the V3 phase-2 migration adds the events table.
 */
export function useMyEvents(fromISO, toISO) {
  const { me } = useAuth();
  return useQuery({
    queryKey: ["events", fromISO, toISO],
    queryFn: async () => {
      const { data, error } = await supabase.from("events").select("*")
        .gte("starts_at", fromISO).lt("starts_at", toISO).order("starts_at");
      if (error) { if (missingTable(error)) return []; throw error; }
      return data.filter((e) => e.created_by === me.id || e.attendee_ids?.includes(me.id));
    },
  });
}

export function useSaveEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...fields }) =>
      id
        ? unwrap(supabase.from("events").update(fields).eq("id", id).select().single())
        : unwrap(supabase.from("events").insert(fields).select().single()),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["events"] }),
  });
}

export function useDeleteEvent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => unwrap(supabase.from("events").delete().eq("id", id)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["events"] }),
  });
}

/** Create or edit a task in any project (`project_id` among the fields). Optimistic on the Tasks board. */
export function useSaveAnyTask() {
  const queryClient = useQueryClient();
  const { me, workspace } = useAuth();
  const key = ["tasks", "all"];
  return useMutation({
    mutationFn: ({ id, ...fields }) =>
      id
        ? unwrap(supabase.from("tasks").update(fields).eq("id", id).select().single())
        : unwrap(supabase.from("tasks").insert({ ...fields, workspace_id: workspace.id, created_by: me.id }).select().single()),
    onMutate: async ({ id, ...fields }) => {
      if (!id) return {};
      // Patch the board and Home's "my day" lists at once; restore them all if the save fails.
      const filters = [{ queryKey: key }, { queryKey: ["my-day"] }];
      await Promise.all(filters.map((f) => queryClient.cancelQueries(f)));
      const snapshots = filters.flatMap((f) => queryClient.getQueriesData(f));
      const before = queryClient.getQueryData(key)?.find((t) => t.id === id)
        ?? snapshots.flatMap(([, rows]) => rows ?? []).find((t) => t.id === id);
      const patch = { ...fields };
      if (fields.status === "done" && before?.status !== "done") patch.completed_at = new Date().toISOString();
      if (fields.status && fields.status !== "done") patch.completed_at = null;
      filters.forEach((f) => queryClient.setQueriesData(f, (rows) => rows?.map((r) => (r.id === id ? { ...r, ...patch } : r))));
      return { before, rollback: () => snapshots.forEach(([k, rows]) => queryClient.setQueryData(k, rows)) };
    },
    onSuccess: (row, _vars, ctx) => { alertsForTaskSave(ctx?.before, row, me.id); noteRecurring(ctx?.before, row); },
    onError: (_err, _vars, ctx) => ctx?.rollback?.(),
    onSettled: () => invalidateTaskViews(queryClient),
  });
}

export function useDeleteAnyTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => moveToTrash("task", "tasks", id),
    onSuccess: (_data, id) => queryClient.setQueryData(["tasks", "all"], (rows) => rows?.filter((t) => t.id !== id)),
    onSettled: () => { invalidateTaskViews(queryClient); queryClient.invalidateQueries({ queryKey: ["trash"] }); },
  });
}

// ── V3 phase 3: capacity and team focus ──────────────────────────────────────

export const DEFAULT_CAPACITY = 32;

/** { memberId → weekly capacity in hours }. Empty (everyone 32h) until the phase-3 migration. */
export function useCapacities() {
  const { workspace } = useAuth();
  return useQuery({
    queryKey: ["capacities"],
    queryFn: async () => {
      const { data, error } = await supabase.from("members").select("id, capacity_hours").eq("workspace_id", workspace.id);
      if (error) { if (/capacity_hours|does not exist|schema cache/i.test(error.message)) return {}; throw error; }
      return Object.fromEntries(data.map((m) => [m.id, m.capacity_hours]));
    },
  });
}

export function useSetCapacity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, hours }) => unwrap(supabase.rpc("set_member_capacity", { p_member: memberId, p_hours: hours })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["capacities"] }),
  });
}

/** Everyone's finished focus sessions since a moment (Insights). [] until the phase-2 migration. */
export function useTeamFocus(sinceISO) {
  return useQuery({
    queryKey: ["team-focus", sinceISO],
    queryFn: async () => {
      const { data, error } = await supabase.from("focus_sessions").select("member_id, focused_seconds, started_at")
        .eq("status", "done").gte("started_at", sinceISO);
      if (error) { if (/does not exist|schema cache/i.test(error.message)) return []; throw error; }
      return data;
    },
  });
}

/** Hours a task should take: its estimate, or a guess by priority (urgent 6h, high 5h, otherwise 3h). */
export const taskHours = (t) => (t.estimate_minutes ? t.estimate_minutes / 60 : ({ urgent: 6, high: 5 }[t.priority] ?? 3));

/** Open-task hours for a member, rounded to the half hour. */
export const workloadHours = (tasks, memberId) =>
  Math.round(tasks.filter((t) => t.assignee_id === memberId && t.status !== "done")
    .reduce((sum, t) => sum + taskHours(t), 0) * 2) / 2;

// ── task templates ───────────────────────────────────────────────────────────

/** Task templates in this workspace. null (not an error) before the task-templates database update. */
export function useTaskTemplates() {
  return useQuery({
    queryKey: ["task-templates"],
    queryFn: async () => {
      const { data, error } = await supabase.from("task_templates").select("*").order("name");
      if (error) { if (missingTable(error)) return null; throw error; }
      return data;
    },
  });
}

export function useSaveTaskTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...fields }) =>
      id
        ? unwrap(supabase.from("task_templates").update(fields).eq("id", id).select().single())
        : unwrap(supabase.from("task_templates").insert(fields).select().single()),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["task-templates"] }),
  });
}

export function useDeleteTaskTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => unwrap(supabase.from("task_templates").delete().eq("id", id)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["task-templates"] }),
  });
}

/**
 * Adds a template's tasks to a project, after its existing tasks. Due dates are start + offset_days.
 * One person can be given all of them. No assignment alerts here, so a 10-task template doesn't
 * send 10 messages; the bell still shows "gave you a new task" for each.
 */
export function useApplyTaskTemplate() {
  const queryClient = useQueryClient();
  const { me, workspace } = useAuth();
  return useMutation({
    mutationFn: async ({ template, projectId, startDate, assigneeId }) => {
      const last = await unwrap(supabase.from("tasks").select("position").eq("project_id", projectId).order("position", { ascending: false }).limit(1));
      const base = last[0]?.position ?? 0;
      const [y, m, d] = startDate.split("-").map(Number);
      const dueOn = (offset) => {
        if (offset === null || offset === undefined || offset === "") return null;
        const date = new Date(Date.UTC(y, m - 1, d + Number(offset)));
        return date.toISOString().slice(0, 10);
      };
      const rows = (template.items ?? []).filter((i) => i.title?.trim()).map((item, i) => ({
        workspace_id: workspace.id, project_id: projectId, created_by: me.id,
        title: item.title.trim(), description: item.description?.trim() || null,
        priority: item.priority || "medium", status: "todo", due_date: dueOn(item.offset_days),
        assignee_id: assigneeId || null, position: base + i + 1,
      }));
      if (!rows.length) return [];
      return unwrap(supabase.from("tasks").insert(rows).select());
    },
    onSettled: (_rows, _err, { projectId }) => {
      for (const k of [keys.tasks(projectId), ["tasks"], keys.projects, ["activity"]]) queryClient.invalidateQueries({ queryKey: k });
    },
  });
}

// ── departments ──────────────────────────────────────────────────────────────

/** Departments in this workspace. null (not an error) before the departments database update. */
export function useDepartments() {
  return useQuery({
    queryKey: ["departments"],
    queryFn: async () => {
      const { data, error } = await supabase.from("departments").select("*").order("name");
      if (error) { if (missingTable(error)) return null; throw error; }
      return data;
    },
  });
}

/** { memberId: departmentId | null }, or null before the update (kept apart from useMembers so it can't break it). */
export function useMemberDepartments() {
  const { workspace } = useAuth();
  return useQuery({
    queryKey: ["member-departments"],
    queryFn: async () => {
      const { data, error } = await supabase.from("members").select("id, department_id").eq("workspace_id", workspace.id);
      if (error) { if (/department_id|does not exist|schema cache/i.test(error.message)) return null; throw error; }
      return Object.fromEntries(data.map((m) => [m.id, m.department_id]));
    },
  });
}

export function useSaveDepartment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...fields }) =>
      id
        ? unwrap(supabase.from("departments").update(fields).eq("id", id).select().single())
        : unwrap(supabase.from("departments").insert(fields).select().single()),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["departments"] }),
  });
}

export function useDeleteDepartment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => unwrap(supabase.from("departments").delete().eq("id", id)),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["departments"] });
      queryClient.invalidateQueries({ queryKey: ["member-departments"] });
    },
  });
}

/** Puts people into a department (or none). changes: [{ memberId, departmentId | null }]. Admins only. */
export function useSetMemberDepartments() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (changes) => {
      for (const { memberId, departmentId } of changes) {
        const { error } = await supabase.rpc("set_member_department", { p_member: memberId, p_department: departmentId });
        if (error) throw error;
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["member-departments"] }),
  });
}

// ── invites ──────────────────────────────────────────────────────────────────

async function postInvites(body) {
  const { data } = await supabase.auth.getSession();
  const resp = await fetch("/api/invites", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: JSON.stringify(body),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(json.error || `Invite failed (${resp.status})`);
  return json.results ?? [];
}

/** Pending invites (admins only). null before the invites update is applied. */
export function useInvites() {
  const { isAdmin } = useAuth();
  return useQuery({
    queryKey: ["invites"],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await supabase.from("invites").select("*").eq("status", "pending").order("created_at", { ascending: false });
      if (error) {
        if (/invites|does not exist|schema cache/i.test(error.message)) return null;
        throw error;
      }
      return data;
    },
  });
}

export function useSendInvites() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ emails, role }) => postInvites({ action: "send", emails, role }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["invites"] }),
  });
}

export function useResendInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (inviteId) => postInvites({ action: "resend", inviteId }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["invites"] }),
  });
}

export function useRevokeInvite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (inviteId) => unwrap(supabase.from("invites").update({ status: "revoked" }).eq("id", inviteId)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["invites"] }),
  });
}

export function useResetJoinCode() {
  const { refreshMe } = useAuth();
  return useMutation({
    mutationFn: () => unwrap(supabase.rpc("reset_join_code")),
    onSettled: () => refreshMe(),
  });
}

export const inviteLink = (invite) => `${window.location.origin}/?invite=${invite.token}`;

// ── trash ────────────────────────────────────────────────────────────────────

const isMissingTrash = (err) => /trash_item|list_trash|function .* does not exist|schema cache/i.test(err?.message ?? "");
export const TRASH_DAYS = 30;

/**
 * Deleting moves a project, task or client to the Trash. Returns { trashed: true }, or
 * { trashed: false } if the Trash update isn't applied yet and the row was deleted for good instead.
 */
async function moveToTrash(kind, table, id) {
  const { error } = await supabase.rpc("trash_item", { p_kind: kind, p_id: id });
  if (!error) return { trashed: true };
  if (!isMissingTrash(error)) throw error;
  await unwrap(supabase.from(table).delete().eq("id", id));
  return { trashed: false };
}

function invalidateAfterTrash(queryClient) {
  invalidateTaskViews(queryClient);
  for (const key of [keys.clients, ["trash"], ["comments"], ["files"], ["project"]]) queryClient.invalidateQueries({ queryKey: key });
}

/** Brings an item back from the Trash. Plain function so a toast's Undo works after the page has changed. */
export async function restoreFromTrash(queryClient, kind, id) {
  await unwrap(supabase.rpc("restore_trash_item", { p_kind: kind, p_id: id }));
  invalidateAfterTrash(queryClient);
}

/** Everything in the Trash, newest first. null before the Trash update is applied. */
export function useTrash() {
  return useQuery({
    queryKey: ["trash"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("list_trash_items");
      if (error) {
        if (isMissingTrash(error)) return null;
        throw error;
      }
      return data;
    },
  });
}

export function useRestoreTrashItem() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: ({ kind, id }) => restoreFromTrash(queryClient, kind, id) });
}

/** Deletes for good, with the item's files: a project's folder and any comment attachments. */
export function usePurgeTrashItem() {
  const queryClient = useQueryClient();
  const { workspace } = useAuth();
  return useMutation({
    mutationFn: async ({ kind, id }) => {
      const files = kind === "project" ? await projectFilePaths(workspace.id, id) : [];
      const attachments = await unwrap(supabase.rpc("purge_trash_item", { p_kind: kind, p_id: id }));
      const paths = [...new Set([...files, ...(attachments ?? [])])];
      // Files go after the rows: if this fails the item is already gone and nothing points at them.
      for (let i = 0; i < paths.length; i += 100) await storage().remove(paths.slice(i, i + 100));
    },
    onSettled: () => invalidateAfterTrash(queryClient),
  });
}

async function projectFilePaths(workspaceId, projectId) {
  const out = [];
  for (const folder of [`${workspaceId}/${projectId}`, `${workspaceId}/${projectId}/comments`]) {
    const { data } = await storage().list(folder, { limit: 1000 });
    for (const f of data ?? []) if (f.id) out.push(`${folder}/${f.name}`);
  }
  return out;
}

/** Which optional task columns this database has: { checklist, recurrence, estimate } (false before each update). */
export function useTaskExtras() {
  return useQuery({
    queryKey: ["task-extras"],
    staleTime: Infinity,
    queryFn: async () => {
      const has = async (col) => !(await supabase.from("tasks").select(col).limit(1)).error;
      const [checklist, recurrence, estimate] = await Promise.all([has("checklist"), has("recurrence"), has("estimate_minutes")]);
      return { checklist, recurrence, estimate };
    },
  });
}

// ── time tracking ────────────────────────────────────────────────────────────

const isMissingTime = (err) => /time_entries|does not exist|schema cache/i.test(err?.message ?? "");

/** Time logged on one task, newest first. null before the time-tracking update. */
export function useTimeEntries(taskId) {
  return useQuery({
    queryKey: ["time", "task", taskId],
    enabled: Boolean(taskId),
    queryFn: async () => {
      const { data, error } = await supabase.from("time_entries").select("*").eq("task_id", taskId)
        .order("spent_on", { ascending: false }).order("created_at", { ascending: false });
      if (error) { if (isMissingTime(error)) return null; throw error; }
      return data;
    },
  });
}

/** Minutes logged per task in a project: Map(taskId → minutes). Empty before the update. */
export function useProjectTime(projectId) {
  return useQuery({
    queryKey: ["time", "project", projectId],
    enabled: Boolean(projectId),
    queryFn: async () => {
      const { data, error } = await supabase.from("time_entries").select("task_id, minutes").eq("project_id", projectId);
      if (error) { if (isMissingTime(error)) return new Map(); throw error; }
      const byTask = new Map();
      for (const e of data) byTask.set(e.task_id, (byTask.get(e.task_id) ?? 0) + e.minutes);
      return byTask;
    },
  });
}

/** Every entry since a day ("YYYY-MM-DD"), for Insights. [] before the update. */
export function useTimeSince(sinceDay) {
  return useQuery({
    queryKey: ["time", "since", sinceDay],
    queryFn: async () => {
      const { data, error } = await supabase.from("time_entries").select("member_id, project_id, task_id, minutes, spent_on").gte("spent_on", sinceDay);
      if (error) { if (isMissingTime(error)) return []; throw error; }
      return data;
    },
  });
}

export function useLogTime() {
  const queryClient = useQueryClient();
  const { me } = useAuth();
  return useMutation({
    mutationFn: ({ taskId, minutes, spentOn, note }) =>
      unwrap(supabase.from("time_entries").insert({ task_id: taskId, member_id: me.id, minutes, spent_on: spentOn, note: note || null }).select().single()),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["time"] }),
  });
}

export function useDeleteTimeEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id) => unwrap(supabase.from("time_entries").delete().eq("id", id)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["time"] }),
  });
}
