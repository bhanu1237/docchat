# Chat with your documents

Upload PDF, DOCX, TXT or Markdown files and ask questions about them. Answers come only from your own documents, with the file and page cited. If the answer isn't there, the app says so.

Built with Next.js, Express, Postgres with pgvector, and the Gemini API.

## Run

You need Docker and a [Gemini API key](https://aistudio.google.com/apikey).

1. Copy `.env.example` to `.env`.
2. In `.env`, set `GEMINI_API_KEY`, and set `JWT_SECRET` to a random string of at least 32 characters.
3. Start the app:

```bash
docker compose up --build
```

Then open http://localhost:3000.

## More

| For | See |
|---|---|
| How it works, design decisions, security | [docs/architecture.md](docs/architecture.md) |
| Tech stack, commands, repo map, coding rules | [AGENTS.md](AGENTS.md) |
| Settings | [.env.example](.env.example) |
| Known challenges | [docs/challenges.md](docs/challenges.md) |
| What's not built yet | [docs/roadmap.md](docs/roadmap.md) |
| Manual test results | [docs/testing.md](docs/testing.md) |
| How AI agents were used | [docs/ai-notes.md](docs/ai-notes.md) |
