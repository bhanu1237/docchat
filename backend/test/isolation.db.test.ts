import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { db, schemaSql } from "./helpers/pglitePg.ts";
import { createApp } from "../src/app.ts";
import { signSession } from "../src/auth/session.ts";
import { ingestDocument } from "../src/documents/ingest.ts";

// Runs before the imports above, because env.ts reads some values at import time.
const gemini = vi.hoisted(() => {
  process.env.JWT_SECRET = "test-secret-for-db-tests-at-least-32-chars";
  process.env.TOP_K = "6";
  process.env.MIN_SCORE = "0.3";
  return {
    /** Runs while the "LLM" is answering, i.e. between retrieval and the chat insert. */
    duringGenerate: undefined as (() => Promise<void>) | undefined,
    /** Delays document (not question) embedding, to keep a document in "processing". */
    documentGate: undefined as Promise<void> | undefined,
    prompts: [] as string[],
  };
});

vi.mock("pg", async () => (await import("./helpers/pglitePg.ts")).pgMock);

vi.mock("../src/lib/gemini.ts", () => {
  // "alpha" and "beta" texts are orthogonal, so retrieval can target one topic or both.
  const embed = (text: string): number[] => {
    const v = new Array<number>(1536).fill(0);
    if (text.includes("alpha")) v[0] = 1;
    if (text.includes("beta")) v[1] = 1;
    if (!v[0] && !v[1]) v[2] = 1;
    return v;
  };
  return {
    CHAT_RETRIES: 1,
    INGEST_RETRIES: 1,
    geminiPost: vi.fn(
      async (_path: string, body: { requests: { content: { parts: { text: string }[] }; taskType: string }[] }) => {
        if (body.requests[0]?.taskType === "RETRIEVAL_DOCUMENT") await gemini.documentGate;
        return { embeddings: body.requests.map((r) => ({ values: embed(r.content.parts[0]!.text) })) };
      },
    ),
    // Cites every source it was given.
    generateText: vi.fn(async (_system: string, user: string) => {
      gemini.prompts.push(user);
      await gemini.duringGenerate?.();
      const marks = [...user.matchAll(/<source id="(\d+)"/g)].map((m) => `[${m[1]}]`).join("");
      return { text: `The answer is here ${marks}.`, complete: true };
    }),
  };
});

const app = createApp();

interface TestUser {
  id: string;
  cookie: string;
}

/** Inserts directly: going through signup would spend bcrypt time and the auth rate limit. */
async function createUser(name: string): Promise<TestUser> {
  const { rows } = await db.query<{ id: string }>(
    "INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING id",
    [`${name}@example.test`],
  );
  const id = rows[0]!.id;
  return { id, cookie: `session=${signSession(id)}` };
}

async function waitForStatus(documentId: string, status: "ready" | "failed" = "ready"): Promise<void> {
  await vi.waitFor(
    async () => {
      const { rows } = await db.query<{ status: string }>("SELECT status FROM documents WHERE id = $1", [documentId]);
      expect(rows[0]?.status).toBe(status);
    },
    { timeout: 5000, interval: 10 },
  );
}

async function upload(user: TestUser, text: string, filename = "doc.txt"): Promise<string> {
  const res = await request(app)
    .post("/api/documents")
    .set("Cookie", user.cookie)
    .attach("file", Buffer.from(text), filename);
  expect(res.status).toBe(202);
  const id: string = res.body.document.id;
  await waitForStatus(id);
  return id;
}

function replace(user: TestUser, documentId: string, text: string) {
  return request(app)
    .put(`/api/documents/${documentId}`)
    .set("Cookie", user.cookie)
    .attach("file", Buffer.from(text), "new.txt");
}

function remove(user: TestUser, documentId: string) {
  return request(app).delete(`/api/documents/${documentId}`).set("Cookie", user.cookie);
}

async function ask(user: TestUser, question: string) {
  const res = await request(app).post("/api/chat").set("Cookie", user.cookie).send({ question });
  expect(res.status).toBe(200);
  return res.body.turn as { id: string; answered: boolean; answer: string; citations: { documentId: string }[] };
}

async function chunkContents(documentId: string): Promise<string[]> {
  const { rows } = await db.query<{ content: string }>(
    "SELECT content FROM chunks WHERE document_id = $1 ORDER BY chunk_index",
    [documentId],
  );
  return rows.map((r) => r.content);
}

async function turnIds(user: TestUser): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>("SELECT id FROM chat_turns WHERE user_id = $1", [user.id]);
  return rows.map((r) => r.id).sort();
}

let a: TestUser;
let b: TestUser;

beforeEach(async () => {
  gemini.duringGenerate = undefined;
  gemini.documentGate = undefined;
  gemini.prompts.length = 0;
  await db.exec("TRUNCATE users CASCADE");
  a = await createUser("a");
  b = await createUser("b");
});

afterAll(async () => {
  await db.close();
});

describe("schema.sql", () => {
  it("can be applied a second time", async () => {
    await expect(db.exec(schemaSql)).resolves.toBeDefined();
  });
});

describe("tenant isolation", () => {
  it("gives B a 404 for A's document and leaves it intact", async () => {
    const id = await upload(a, "alpha secret of A");
    await ask(a, "alpha?");
    const turnsBefore = await turnIds(a);

    for (const res of [await replace(b, id, "alpha overwritten by B"), await remove(b, id)]) {
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    }

    expect(await chunkContents(id)).toEqual(["alpha secret of A"]);
    expect(await turnIds(a)).toEqual(turnsBefore);
    const list = await request(app).get("/api/documents").set("Cookie", a.cookie);
    expect(list.body.documents).toMatchObject([{ id, version: 1, status: "ready" }]);
  });

  it("never lists, retrieves or clears A's data for B", async () => {
    const aDoc = await upload(a, "alpha secret of A");
    await ask(a, "alpha?");
    const aTurns = await turnIds(a);

    const list = await request(app).get("/api/documents").set("Cookie", b.cookie);
    expect(list.body.documents).toEqual([]);

    gemini.prompts.length = 0;
    expect(await ask(b, "alpha?")).toMatchObject({ answered: false, citations: [] });
    expect(gemini.prompts).toEqual([]);

    const bDoc = await upload(b, "alpha notes of B");
    const turn = await ask(b, "alpha?");
    expect(turn.citations.map((c) => c.documentId)).toEqual([bDoc]);
    expect(gemini.prompts.join()).not.toContain("secret of A");

    const history = await request(app).get("/api/chat/history").set("Cookie", b.cookie);
    expect(JSON.stringify(history.body)).not.toContain(aDoc);
    expect((await request(app).delete("/api/chat/history").set("Cookie", b.cookie)).status).toBe(204);
    expect(await turnIds(a)).toEqual(aTurns);
  });
});

describe("delete means gone", () => {
  it("removes the chunks and every turn citing the document, and nothing else", async () => {
    const alpha = await upload(a, "alpha facts");
    const beta = await upload(a, "beta facts");
    const onlyAlpha = await ask(a, "alpha?");
    const onlyBeta = await ask(a, "beta?");
    const both = await ask(a, "alpha beta?");
    expect(onlyAlpha.citations.map((c) => c.documentId)).toEqual([alpha]);
    expect(both.citations.map((c) => c.documentId).sort()).toEqual([alpha, beta].sort());

    expect((await remove(a, alpha)).status).toBe(204);

    expect(await chunkContents(alpha)).toEqual([]);
    expect(await chunkContents(beta)).toEqual(["beta facts"]);
    expect(await turnIds(a)).toEqual([onlyBeta.id]);
  });
});

describe("replace", () => {
  it("drops old chunks and citing turns at once, then stores only the new text", async () => {
    const id = await upload(a, "alpha old text");
    await ask(a, "alpha?");

    let release!: () => void;
    gemini.documentGate = new Promise<void>((resolve) => (release = resolve));
    try {
      expect((await replace(a, id, "alpha new text")).status).toBe(202);
      expect(await chunkContents(id)).toEqual([]);
      expect(await turnIds(a)).toEqual([]);
    } finally {
      release();
    }

    await waitForStatus(id);
    expect(await chunkContents(id)).toEqual(["alpha new text"]);
  });

  it("discards a late ingest of the previous version", async () => {
    const id = await upload(a, "alpha old text");
    expect((await replace(a, id, "alpha new text")).status).toBe(202);
    await waitForStatus(id);

    await ingestDocument({
      documentId: id,
      userId: a.id,
      version: 1,
      buffer: Buffer.from("alpha stale text"),
      kind: "txt",
    });

    expect(await chunkContents(id)).toEqual(["alpha new text"]);
  });
});

/**
 * These cover a change that COMMITS while the model is answering: the route's re-check must
 * then drop the answer. They do NOT cover a delete/replace overlapping the insert transaction
 * itself, so they would still pass if FOR SHARE were removed. That needs a real Postgres
 * with two connections.
 */
describe("chat insert race guard", () => {
  async function expectDroppedAnswer() {
    const turn = await ask(a, "alpha?");
    expect(gemini.prompts).toHaveLength(1);
    expect(turn).toMatchObject({ answered: false, citations: [] });
    const { rows } = await db.query("SELECT answered, answer, citations FROM chat_turns WHERE user_id = $1", [a.id]);
    expect(rows).toEqual([{ answered: false, answer: turn.answer, citations: [] }]);
    expect(turn.answer).not.toContain("The answer is here");
  }

  // Keeps the change's timestamp clearly after the request's (ms-precision) retrieval time.
  const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

  it("drops the answer if the cited document is deleted meanwhile", async () => {
    const id = await upload(a, "alpha old text");
    gemini.duringGenerate = async () => {
      expect((await remove(a, id)).status).toBe(204);
    };
    await expectDroppedAnswer();
  });

  it("drops the answer if the cited document is replaced and still processing", async () => {
    const id = await upload(a, "alpha old text");
    let release!: () => void;
    gemini.duringGenerate = async () => {
      await tick();
      gemini.documentGate = new Promise<void>((resolve) => (release = resolve));
      expect((await replace(a, id, "alpha new text")).status).toBe(202);
    };
    try {
      await expectDroppedAnswer();
    } finally {
      release?.();
    }
    await waitForStatus(id);
  });

  it("drops the answer if the replacement is already ready again", async () => {
    const id = await upload(a, "alpha old text");
    gemini.duringGenerate = async () => {
      await tick();
      expect((await replace(a, id, "alpha new text")).status).toBe(202);
      await waitForStatus(id);
    };
    await expectDroppedAnswer();
  });

  it("keeps the answer if only an uncited document changes", async () => {
    const alpha = await upload(a, "alpha text");
    const beta = await upload(a, "beta text");
    gemini.duringGenerate = async () => {
      expect((await remove(a, beta)).status).toBe(204);
    };
    const turn = await ask(a, "alpha?");
    expect(turn.answered).toBe(true);
    expect(turn.citations.map((c) => c.documentId)).toEqual([alpha]);
  });
});

describe("uppercase document ids", () => {
  it("delete removes citing turns even when the id is sent in uppercase", async () => {
    const id = await upload(a, "alpha facts");
    await upload(a, "beta facts");
    await ask(a, "alpha?");
    const keep = await ask(a, "beta?");

    expect((await remove(a, id.toUpperCase())).status).toBe(204);

    expect(await chunkContents(id)).toEqual([]);
    expect(await turnIds(a)).toEqual([keep.id]);
  });

  it("replace removes citing turns even when the id is sent in uppercase", async () => {
    const id = await upload(a, "alpha old text");
    await ask(a, "alpha?");

    expect((await replace(a, id.toUpperCase(), "alpha new text")).status).toBe(202);
    await waitForStatus(id);

    expect(await turnIds(a)).toEqual([]);
    expect(await chunkContents(id)).toEqual(["alpha new text"]);
  });
});
