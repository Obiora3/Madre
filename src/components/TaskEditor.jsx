// Create or edit any task from outside its project page (Home, Tasks board, search),
// with the task's comments. Wraps the project page's TaskDialog.
import { useMemo } from "react";
import { TaskDialog } from "../pages/project/TaskDialog.jsx";
import {
  useComments, useDeleteAnyTask, useDeleteComment, useMembers, useProjects, useSaveAnyTask, useSaveComment,
} from "../lib/queries.js";
import { useQueryClient } from "@tanstack/react-query";

export function TaskEditor({ open, task, defaults, onClose }) {
  const queryClient = useQueryClient();
  const members = useMembers();
  const projects = useProjects();
  const save = useSaveAnyTask();
  const remove = useDeleteAnyTask();
  const projectId = task?.project_id;
  const commentsQuery = useComments(projectId);
  const saveComment = useSaveComment(projectId);
  const deleteComment = useDeleteComment(projectId);

  const openProjects = useMemo(
    () => (projects.data ?? []).filter((p) => p.status !== "done"),
    [projects.data],
  );
  const comments = useMemo(
    () => (commentsQuery.data ?? []).filter((c) => task && c.task_id === task.id),
    [commentsQuery.data, task],
  );

  function onSave(fields) {
    if (fields.id) {
      // Send only what changed, so a teammate's edit to another field of this task isn't overwritten.
      const changed = Object.fromEntries(Object.entries(fields).filter(([k, v]) => k !== "id" && (task?.[k] ?? null) !== (v ?? null)));
      if (!Object.keys(changed).length) return Promise.resolve(task);
      return save.mutateAsync({ id: fields.id, ...changed });
    }
    // New tasks go to the bottom of their column.
    const all = queryClient.getQueryData(["tasks", "all"]) ?? [];
    const position = Math.max(0, ...all.map((t) => t.position ?? 0)) + 1;
    return save.mutateAsync({ position, ...fields });
  }

  return (
    <TaskDialog
      open={open}
      task={task}
      defaults={defaults}
      members={members.data ?? []}
      projects={openProjects}
      onClose={onClose}
      onSave={onSave}
      onDelete={(id) => remove.mutateAsync(id)}
      saving={save.isPending}
      deleting={remove.isPending}
      comments={comments}
      commentHandlers={task ? {
        onPost: (body) => saveComment.mutateAsync({ body, taskId: task.id }),
        onEdit: (id, body) => saveComment.mutateAsync({ id, body }),
        onDelete: (id) => deleteComment.mutateAsync(id),
      } : null}
    />
  );
}
