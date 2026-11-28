// Server data hooks (TanStack Query). Row-level security already limits every
// query to the signed-in member's workspace; inserts must still set workspace_id.
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase, unwrap } from "./supabase.js";
import { useAuth } from "../auth/AuthProvider.jsx";

export const keys = {
  members: ["members"],
  clients: ["clients"],
  projects: ["projects"],
  tasks: (projectId) => ["tasks", projectId],
};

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
    queryFn: () => unwrap(supabase.from("clients").select("id, name").order("name")),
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
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.projects }),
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
      return { rollback: optimisticPatch(queryClient, key, id, fields) };
    },
    onSuccess: (row, { id }) => {
      if (!id) queryClient.setQueryData(key, (rows) => [...(rows ?? []), row]);
    },
    onError: (_err, _vars, ctx) => ctx?.rollback?.(),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: keys.projects }); // progress counts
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
    },
  });
}
