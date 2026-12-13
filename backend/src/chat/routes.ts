import { Router } from "express";
import { z } from "zod";
import type { ChatHistoryResponse, ChatResponse, ChatTurn, Citation } from "@app/shared";
import { query, withTransaction } from "../lib/db.ts";
import { chatLimiter } from "../lib/limits.ts";
import { NOT_FOUND_MESSAGE } from "../rag/prompt.ts";
import { getUserId } from "../auth/middleware.ts";
import { answerQuestion } from "../rag/answer.ts";
import { GeminiError } from "../lib/gemini.ts";
import { HttpError } from "../lib/errors.ts";

export const chatRouter = Router();

const askSchema = z.object({
  question: z
    .string()
    .transform((q) => q.replace(/\u0000/g, "").trim())
    .pipe(z.string().min(1, "Please enter a question.").max(2000)),
});

interface TurnRow {
  id: string;
  question: string;
  answer: string;
  answered: boolean;
  citations: Citation[];
  created_at: Date;
}

const toTurn = (r: TurnRow): ChatTurn => ({
  id: r.id,
  question: r.question,
  answer: r.answer,
  answered: r.answered,
  citations: r.citations,
  createdAt: r.created_at.toISOString(),
});

chatRouter.post("/", chatLimiter, async (req, res) => {
  const userId = getUserId(req);
  const { question } = askSchema.parse(req.body);

  // Database clock at retrieval time, to detect documents replaced/deleted while the LLM was answering.
  const { rows: clock } = await query<{ t: Date }>(`SELECT now() AS t`);
  const retrievedAt = clock[0]!.t;
  let result: Awaited<ReturnType<typeof answerQuestion>>;
  try {
    result = await answerQuestion(userId, question);
  } catch (e) {
    if (e instanceof GeminiError) {
      const msg =
        e.status === 429
          ? "The AI service's rate limit or quota was reached. Please wait a minute and try again."
          : "The AI service couldn't answer right now. Please try again.";
      throw new HttpError(503, "AI_UNAVAILABLE", msg);
    }
    throw e;
  }

  const row = await withTransaction(async (client) => {
    const ids = [...new Set(result.citations.map((c) => c.documentId))];
    if (ids.length > 0) {
      // FOR SHARE makes a concurrent replace/delete wait until this insert commits; its cleanup
      // then removes this turn. If the change already happened, the citations are stale: drop the answer.
      const { rows: live } = await client.query<{ id: string }>(
        `SELECT id FROM documents
         WHERE user_id = $1 AND id = ANY($2::uuid[]) AND status = 'ready' AND updated_at <= $3
         FOR SHARE`,
        [userId, ids, retrievedAt],
      );
      if (live.length !== ids.length) result = { answer: NOT_FOUND_MESSAGE, answered: false, citations: [] };
    }
    const { rows } = await client.query<TurnRow>(
      `INSERT INTO chat_turns (user_id, question, answer, answered, citations)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id, question, answer, answered, citations, created_at`,
      [userId, question, result.answer, result.answered, JSON.stringify(result.citations)],
    );
    return rows[0]!;
  });
  const body: ChatResponse = { turn: toTurn(row) };
  res.json(body);
});

chatRouter.get("/history", async (req, res) => {
  const userId = getUserId(req);
  const { rows } = await query<TurnRow>(
    `SELECT * FROM (
       SELECT id, question, answer, answered, citations, created_at
       FROM chat_turns WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100
     ) t ORDER BY created_at ASC`,
    [userId],
  );
  const body: ChatHistoryResponse = { turns: rows.map(toTurn) };
  res.json(body);
});

chatRouter.delete("/history", async (req, res) => {
  const userId = getUserId(req);
  await query(`DELETE FROM chat_turns WHERE user_id = $1`, [userId]);
  res.status(204).end();
});
