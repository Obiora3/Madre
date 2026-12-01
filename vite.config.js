import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import alertsHandler from "./api/alerts.js";
import invitesHandler from "./api/invites.js";
import dailyRemindersHandler from "./api/cron/daily-reminders.js";

function createJsonResponse(res) {
  return {
    setHeader(name, value) {
      res.setHeader(name, value);
    },
    status(code) {
      res.statusCode = code;
      return this;
    },
    json(payload) {
      if (!res.getHeader("Content-Type")) res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(payload));
    }
  };
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];

    req.on("data", (chunk) => chunks.push(chunk));
    req.on("error", reject);
    req.on("end", () => {
      if (!chunks.length) return resolve({});

      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(error);
      }
    });
  });
}

function localApiPlugin() {
  return {
    name: "madre-local-api",
    configureServer(server) {
      const handlers = {
        "/api/alerts": alertsHandler,
        "/api/invites": invitesHandler,
        "/api/cron/daily-reminders": dailyRemindersHandler,
      };

      Object.entries(handlers).forEach(([path, handler]) => server.middlewares.use(path, async (req, res) => {
        try {
          req.body = await parseJsonBody(req);
          await handler(req, createJsonResponse(res));
        } catch (error) {
          console.error(error);
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: error.message }));
        }
      }));
    }
  };
}

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));

  return {
    plugins: [react(), tailwindcss(), localApiPlugin()],
    server: {
      port: 5174,
      host: "0.0.0.0"
    },
    build: {
      sourcemap: false,
      rollupOptions: {
        output: {
          // Libraries in their own files: they download in parallel and stay cached across app updates.
          manualChunks: {
            react: ["react", "react-dom"],
            router: ["react-router"],
            supabase: ["@supabase/supabase-js"],
            query: ["@tanstack/react-query"],
          },
        },
      },
    }
  };
});
