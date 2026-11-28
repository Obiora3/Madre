import { createBrowserRouter, Navigate, RouterProvider } from "react-router";
import { useAuth } from "./auth/AuthProvider.jsx";
import { AppLayout } from "./layouts/AppLayout.jsx";
import { ErrorText, FullPageSpinner } from "./components/ui.jsx";
import { ResetPassword, SignIn } from "./pages/SignIn.jsx";
import { Onboarding } from "./pages/Onboarding.jsx";
import { Settings } from "./pages/settings/Settings.jsx";
import { NotFound } from "./pages/NotFound.jsx";
import { Home } from "./pages/Home.jsx";
import { Clients } from "./pages/clients/Clients.jsx";
import { ClientDetail } from "./pages/clients/ClientDetail.jsx";
import { Projects } from "./pages/projects/Projects.jsx";
import { ProjectDetail } from "./pages/project/ProjectDetail.jsx";
import { ProjectReport } from "./pages/project/ProjectReport.jsx";
import { Team } from "./pages/Team.jsx";
import { Tasks } from "./pages/Tasks.jsx";
import { Calendar } from "./pages/Calendar.jsx";
import { Insights } from "./pages/Insights.jsx";

const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      { index: true, element: <Home /> },
      { path: "tasks", element: <Tasks /> },
      { path: "calendar", element: <Calendar /> },
      { path: "insights", element: <Insights /> },
      { path: "team", element: <Team /> },
      { path: "projects", element: <Projects /> },
      { path: "projects/:projectId", element: <ProjectDetail /> },
      { path: "projects/:projectId/report", element: <ProjectReport /> },
      { path: "clients", element: <Clients /> },
      { path: "clients/:clientId", element: <ClientDetail /> },
      { path: "settings/*", element: <Settings /> },
      { path: "signin", element: <Navigate to="/" replace /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

// Decides which top-level screen a visitor sees: sign-in, onboarding or the app.
export function App() {
  const { session, loading, error, workspace, recovering, finishRecovery } = useAuth();

  if (loading) return <FullPageSpinner />;
  if (recovering) return <ResetPassword onDone={finishRecovery} />;
  if (!session) return <SignIn />;
  if (error) return <div className="mx-auto max-w-md p-8"><ErrorText error={error} /></div>;
  if (!workspace) return <Onboarding />;
  return <RouterProvider router={router} />;
}
