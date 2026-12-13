import express from "express";
import cookieParser from "cookie-parser";
import "./types.ts";
import { errorHandler, notFound } from "./lib/errors.ts";
import { authRouter } from "./auth/routes.ts";
import { requireAuth } from "./auth/middleware.ts";
import { documentsRouter } from "./documents/routes.ts";
import { chatRouter } from "./chat/routes.ts";
import { query } from "./lib/db.ts";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1); // requests arrive via the Next.js proxy; use X-Forwarded-For for rate limits
  // One line per API request: method, path, status, duration. Never bodies or query text
  // (questions and answers contain document content).
  app.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      if (req.path !== "/api/health") {
        console.log(`${req.method} ${req.originalUrl.split("?")[0]} ${res.statusCode} ${Date.now() - start}ms`);
      }
    });
    next();
  });
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  // Checks the database too: a load balancer or compose healthcheck should fail when the app
  // cannot serve requests, not just when the process is up.
  app.get("/api/health", async (_req, res) => {
    try {
      await query("SELECT 1");
      res.json({ ok: true });
    } catch (err) {
      console.error("health check failed:", err instanceof Error ? err.message : err);
      res.status(503).json({ ok: false });
    }
  });

  app.use("/api/auth", authRouter);
  app.use("/api/documents", requireAuth, documentsRouter);
  app.use("/api/chat", requireAuth, chatRouter);

  app.use("/api", (_req, _res, next) => next(notFound()));
  app.use(errorHandler);
  return app;
}
