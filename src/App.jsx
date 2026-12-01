import { createBrowserRouter, Navigate, RouterProvider } from "react-router";
import { useAuth } from "./auth/AuthProvider.jsx";
import { AppLayout } from "./layouts/AppLayout.jsx";
import { ErrorText, FullPageSpinner } from "./components/ui.jsx";
import { ResetPassword, SignIn } from "./pages/SignIn.jsx";
import { AcceptInvite, Onboarding } from "./pages/Onboarding.jsx";
import { usePendingInvite } from "./lib/invite.js";
import { NotFound } from "./pages/NotFound.jsx";
import { Home } from "./pages/Home.jsx";
import { Projects } from "./pages/projects/Projects.jsx";
import { Clients } from "./pages/clients/Clients.jsx"; // part of Projects (its Clients view)

// Home and Projects ship with the app; every other page downloads the first time it's opened
// (V3 phase 4: a smaller first load). React Router waits for the page before switching to it.
const page = (load, name) => () => load().then((m) => ({ Component: m[name] }));

const router = createBrowserRouter([
  {
    element: <AppLayout />,
    hydrateFallbackElement: <FullPageSpinner />,
    children: [
      { index: true, element: <Home /> },
      { path: "tasks", lazy: page(() => import("./pages/Tasks.jsx"), "Tasks") },
      { path: "calendar", lazy: page(() => import("./pages/Calendar.jsx"), "Calendar") },
      { path: "insights", lazy: page(() => import("./pages/Insights.jsx"), "Insights") },
      { path: "team", lazy: page(() => import("./pages/Team.jsx"), "Team") },
      { path: "projects", element: <Projects /> },
      { path: "projects/:projectId", lazy: page(() => import("./pages/project/ProjectDetail.jsx"), "ProjectDetail") },
      { path: "projects/:projectId/report", lazy: page(() => import("./pages/project/ProjectReport.jsx"), "ProjectReport") },
      { path: "clients", element: <Clients /> },
      { path: "clients/:clientId", lazy: page(() => import("./pages/clients/ClientDetail.jsx"), "ClientDetail") },
      { path: "settings/*", lazy: page(() => import("./pages/settings/Settings.jsx"), "Settings") },
      { path: "signin", element: <Navigate to="/" replace /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

// Decides which top-level screen a visitor sees: sign-in, onboarding or the app.
export function App() {
  const { session, loading, error, workspace, recovering, finishRecovery } = useAuth();
  const invite = usePendingInvite();

  if (loading) return <FullPageSpinner />;
  if (recovering) return <ResetPassword onDone={finishRecovery} />;
  if (!session) return <SignIn invite={invite} />;
  if (error) return <div className="mx-auto max-w-md p-8"><ErrorText error={error} /></div>;
  if (invite.token) return <AcceptInvite invite={invite} />;
  if (!workspace) return <Onboarding />;
  return <RouterProvider router={router} />;
}
