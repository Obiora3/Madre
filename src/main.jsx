import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { isSupabaseConfigured } from "./lib/supabase.js";
import { applyAppearance } from "./lib/appearance.js";
import { AuthProvider } from "./auth/AuthProvider.jsx";
import { App } from "./App.jsx";
import { Toaster, toast } from "./components/toast.jsx";
import "./index.css";

applyAppearance(); // theme, accent, wallpaper and glass before React renders (no flash)

const queryClient = new QueryClient({
  // Every failed save surfaces the same way; optimistic changes are rolled back by the hook.
  mutationCache: new MutationCache({
    onError: (error) => toast(`Couldn't save: ${error.message ?? "something went wrong"}`, "error"),
  }),
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true } },
});

function MissingConfig() {
  return (
    <div className="mx-auto max-w-md p-8">
      <h1 className="text-lg font-semibold">Supabase isn't configured</h1>
      <p className="mt-2 text-muted">
        Copy <code>.env.example</code> to <code>.env.local</code> and set <code>VITE_SUPABASE_URL</code> and{" "}
        <code>VITE_SUPABASE_ANON_KEY</code>, then restart the dev server.
      </p>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    {isSupabaseConfigured ? (
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <App />
          <Toaster />
        </AuthProvider>
      </QueryClientProvider>
    ) : (
      <MissingConfig />
    )}
  </StrictMode>,
);
