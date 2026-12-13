import type { Citation } from "@app/shared";
import { env } from "../lib/env.ts";
import { generateText } from "../lib/gemini.ts";
import { embedQuery } from "./embed.ts";
import { searchChunks } from "./retrieve.ts";
import { NOT_FOUND_MESSAGE, SYSTEM_PROMPT, buildUserPrompt, parseAnswer } from "./prompt.ts";

export interface AnswerResult {
  answer: string;
  answered: boolean;
  citations: Citation[];
}

const NOT_FOUND: AnswerResult = { answer: NOT_FOUND_MESSAGE, answered: false, citations: [] };

export async function answerQuestion(userId: string, question: string): Promise<AnswerResult> {
  const embedding = await embedQuery(question);
  // Only chunks above the relevance threshold are shown to the model (and so can be cited).
  // If none qualify we skip the LLM entirely: cheaper, and no chance of an unsupported answer.
  const chunks = (await searchChunks(userId, embedding)).filter((c) => c.score >= env.MIN_SCORE);
  if (chunks.length === 0) return { ...NOT_FOUND };

  const { text: raw, complete } = await generateText(SYSTEM_PROMPT, buildUserPrompt(question, chunks));
  // A truncated or blocked answer may have lost its caveats or citations: don't present it.
  if (!complete) return { ...NOT_FOUND };
  return parseAnswer(raw, chunks);
}
