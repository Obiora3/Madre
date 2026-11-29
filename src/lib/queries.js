// Server data hooks (TanStack Query). Row-level security already limits every
// query to the signed-in member's workspace; inserts must still set workspace_id.
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase, unwrap } from "./supabase.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import { alertsForTaskSave } from "./alerts.js";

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
    onSuccess: (row, _vars, ctx) => alertsForTaskSave(ctx?.before, row, me.id),
    onError: (_err, _vars, ctx) => ctx?.rollback?.(),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: keys.myTasks });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: keys.projects });
      queryClient.invalidateQueries({ queryKey: ["activity"] });
    },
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
    mutationFn: (id) => unwrap(supabase.from("clients").delete().eq("id", id)),
    onSuccess: (_data, id) => queryClient.setQueryData(keys.clients, (rows) => rows?.filter((c) => c.id !== id)),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: keys.clients });
      queryClient.invalidateQueries({ queryKey: keys.projects }); // their projects lose the client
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
    mutationFn: (id) => unwrap(supabase.from("projects").delete().eq("id", id)),
    onSuccess: (_data, id) => {
      queryClient.setQueryData(keys.projects, (rows) => rows?.filter((p) => p.id !== id));
      queryClient.removeQueries({ queryKey: keys.tasks(id) });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.projects }),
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
    },
    onError: (_err, _vars, ctx) => ctx?.rollback?.(),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: keys.projects }); // progress counts
      queryClient.invalidateQueries({ queryKey: keys.activity(projectId) });
      queryClient.invalidateQueries({ queryKey: keys.myTasks });
    },
  });
}

export function useDeleteTask(projectId) {
  const queryClient = useQueryClient();
  const key = keys.tasks(projectId);
  return useMutation({
    mutationFn: (id) => unwrap(supabase.from("tasks").delete().eq("id", id)),
    onSuccess: (_data, id) => queryClient.setQueryData(key, (rows) => rows?.filter((t) => t.id !== id)),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: keys.projects });
      queryClient.invalidateQueries({ queryKey: keys.myTasks });
    },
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

export function useSaveComment(projectId) {
  const queryClient = useQueryClient();
  const { me, workspace } = useAuth();
  const key = keys.comments(projectId);
  return useMutation({
    mutationFn: ({ id, body, taskId = null }) =>
      id
        ? unwrap(supabase.from("comments").update({ body }).eq("id", id).select().single())
        : unwrap(
            supabase.from("comments")
              .insert({ body, task_id: taskId, project_id: projectId, workspace_id: workspace.id, author_id: me.id })
              .select().single(),
          ),
    onSuccess: (row, { id }) =>
      queryClient.setQueryData(key, (rows = []) => (id ? rows.map((c) => (c.id === id ? row : c)) : [...rows, row])),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: keys.activity(projectId) });
    },
  });
}

export function useDeleteComment(projectId) {
  const queryClient = useQueryClient();
  const key = keys.comments(projectId);
  return useMutation({
    mutationFn: (id) => unwrap(supabase.from("comments").delete().eq("id", id)),
    onSuccess: (_data, id) => queryClient.setQueryData(key, (rows) => rows?.filter((c) => c.id !== id)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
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
        supabase.from("activity").select("*").eq("project_id", projectId)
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

/** Create a task in any project (Inbox "Add a card", the Create menu). */
export function useCreateTask() {
  const queryClient = useQueryClient();
  const { me, workspace } = useAuth();
  return useMutation({
    mutationFn: async ({ project_id, ...fields }) => {
      // New tasks go to the bottom of their project's lists.
      const last = await unwrap(supabase.from("tasks").select("position").eq("project_id", project_id).order("position", { ascending: false }).limit(1));
      return unwrap(
        supabase.from("tasks")
          .insert({ position: (last[0]?.position ?? 0) + 1, ...fields, project_id, workspace_id: workspace.id, created_by: me.id })
          .select().single(),
      );
    },
    onSuccess: (row) => alertsForTaskSave(null, row, me.id),
    onSettled: (row) => {
      queryClient.invalidateQueries({ queryKey: keys.myTasks });
      queryClient.invalidateQueries({ queryKey: keys.projects });
      if (row) queryClient.invalidateQueries({ queryKey: keys.tasks(row.project_id) });
    },
  });
}
