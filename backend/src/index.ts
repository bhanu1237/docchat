import { createApp } from "./app.ts";
import { env } from "./lib/env.ts";
import { migrate, pool, query } from "./lib/db.ts";
import { checkGeminiModels } from "./lib/gemini.ts";
import { ingestSlot } from "./documents/routes.ts";

async function main() {
  // Fail fast on missing secrets.
  void env.JWT_SECRET;
  void env.GEMINI_API_KEY;

  await checkGeminiModels();
  await migrate();
  // Ingestion runs in-process; anything left "processing" after a restart was interrupted.
  await query(
    `UPDATE documents SET status = 'failed', error = 'Processing was interrupted. Please upload again.', updated_at = now()
     WHERE status = 'processing'`,
  );

  const server = createApp().listen(env.PORT, (err?: Error) => {
    if (err) {
      console.error(`could not listen on :${env.PORT}:`, err.message);
      process.exit(1);
    }
    console.log(`backend listening on :${env.PORT}`);
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return; // a second signal must not re-run the sequence
    shuttingDown = true;
    console.log(`${signal} received, shutting down`);
    server.close();
    server.closeIdleConnections(); // keep-alive sockets would otherwise hold close() open
    let clean = true;
    // 7s drain + 3s pool.end = 10s max, which is compose's default stop grace period (SIGKILL after that).
    const drained = await ingestSlot.idle(7_000);
    if (!drained) {
      clean = false;
      console.warn("shutdown: ingests still running after 7s, exiting anyway");
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // pool.end() waits for checked-out clients, so it can hang if an ingest still holds one.
      const ended = await Promise.race([
        pool.end().then(() => true),
        new Promise<boolean>((r) => (timer = setTimeout(() => r(false), 3_000))),
      ]);
      if (!ended) {
        clean = false;
        console.warn("shutdown: pool.end timed out after 3s, exiting anyway");
      }
    } catch (e) {
      clean = false;
      console.error("pool.end failed:", e instanceof Error ? e.message : "unknown");
    } finally {
      clearTimeout(timer);
    }
    process.exit(clean ? 0 : 1);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

// Name + message only: reasons may carry document content.
process.on("unhandledRejection", (reason) => {
  console.error(reason instanceof Error ? `unhandledRejection: ${reason.name}: ${reason.message}` : "unhandledRejection: non-Error reason");
});

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
