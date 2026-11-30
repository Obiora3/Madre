import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { Button, EmptyState, ErrorText, Select, Spinner } from "../../components/ui.jsx";
import { ArrowLeftIcon, DownloadIcon, FileIcon } from "../../components/icons.jsx";
import { useActivity, useClients, useComments, useLookup, useMembers, useProject, useTasks } from "../../lib/queries.js";
import { REPORT_PERIODS, buildReport, downloadReport, renderReportHtml } from "../../lib/report.js";

// The report is a standalone HTML document shown in an iframe, so what you see
// here is exactly what downloads and prints.
export function ProjectReport() {
  const { projectId } = useParams();
  const { workspace } = useAuth();
  const [params, setParams] = useSearchParams();
  const periodId = REPORT_PERIODS.some((p) => p.id === params.get("period")) ? params.get("period") : "7";
  const frameRef = useRef(null);
  const [height, setHeight] = useState(1200);

  const projectQuery = useProject(projectId);
  const tasksQuery = useTasks(projectId);
  const activityQuery = useActivity(projectId);
  const commentsQuery = useComments(projectId);
  const membersQuery = useMembers();
  const clients = useLookup(useClients());

  const queries = [projectQuery, tasksQuery, activityQuery, commentsQuery, membersQuery];
  const loading = queries.some((q) => q.isPending);
  const error = queries.find((q) => q.error)?.error;
  const project = projectQuery.data;

  const { report, html } = useMemo(() => {
    if (loading || error || !project) return {};
    const report = buildReport({
      project,
      client: clients.get(project.client_id) ?? null,
      tasks: tasksQuery.data,
      activity: activityQuery.data,
      comments: commentsQuery.data,
      members: membersQuery.data,
      periodId,
    });
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    return { report, html: renderReportHtml(report, { brand: workspace.name, accent: accent || undefined }) };
  }, [loading, error, project, clients, tasksQuery.data, activityQuery.data, commentsQuery.data, membersQuery.data, periodId, workspace.name]);

  // Grow the iframe to its content so the page scrolls, not the frame.
  function fit() {
    const doc = frameRef.current?.contentDocument;
    if (doc?.documentElement) setHeight(doc.documentElement.scrollHeight + 4);
  }

  useEffect(() => {
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  if (loading) return <div className="flex justify-center py-16 text-muted"><Spinner /></div>;
  if (error) return <ErrorText error={error} />;
  if (!project) {
    return (
      <EmptyState title="Project not found" action={<Link to="/projects" className="font-medium text-accent">Back to projects</Link>}>
        It may have been deleted, or the link is wrong.
      </EmptyState>
    );
  }

  return (
    <>
      <Link to={`/projects/${projectId}`} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeftIcon className="size-4" />{project.title}
      </Link>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold tracking-tight">Project report</h1>
        <div className="w-40">
          <Select
            value={periodId}
            onChange={(e) => setParams(e.target.value === "7" ? {} : { period: e.target.value }, { replace: true })}
            aria-label="Report period"
            className="h-9"
          >
            {REPORT_PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </Select>
        </div>
        <Button variant="secondary" size="sm" className="h-9" onClick={() => frameRef.current?.contentWindow?.print()}>
          <FileIcon className="size-4" />Print / PDF
        </Button>
        <Button size="sm" className="h-9" onClick={() => downloadReport(report, html)}>
          <DownloadIcon className="size-4" />Download
        </Button>
      </div>

      <div className="glass overflow-hidden rounded-[22px] p-1.5">
        <iframe
          ref={frameRef}
          title={`${project.title} report`}
          srcDoc={html}
          onLoad={fit}
          style={{ height }}
          className="block w-full rounded-[17px] border-0"
        />
      </div>
      <p className="mt-2 text-xs text-faint">
        To save a PDF, choose Print / PDF and pick “Save as PDF” as the printer. Downloads open in any browser and can be emailed to clients.
      </p>
    </>
  );
}
