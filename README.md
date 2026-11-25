# Kassandra

**Stops your team from undoing its own decisions.** A Forge app for Jira that catches new work contradicting decisions the team already made, and warns on the ticket before it turns into rework.

## How it works: Detect → Warn → Resolve

1. **Detect.** A trigger runs on every issue create and edit. Stage 1 (`src/lib/match.js`) narrows accepted decisions to at most five candidates by keyword, synonym and scope. Stage 2 (`src/lib/judge.js`) asks the Forge LLM one narrow question per candidate. Only a confident `conflict` (≥ 0.6) raises a warning. If the LLM fails, the decision shows as "related", never as a conflict.
2. **Warn.** The issue panel shows the decision, its reasoning, who decided and when. The first detection also posts a comment.
3. **Resolve.** Follow the decision, propose a change (creates a Proposed decision and mentions the owners), or dismiss. Accepting a proposal marks the old decision Superseded.

Unchanged issues are not re-judged (content hash), so edits to unrelated fields cost no LLM calls.

## Surfaces

| Module | What it does |
|---|---|
| `jira:issuePanel` | The warning and the three resolve buttons |
| `jira:projectPage` "Decisions" | Decision log, Log decision, accept/reject proposals, Load sample project |
| `rovo:agent` Kassandra | Answers "does this go against anything?" and "why did we choose X?" |
| `rovo:mcp` | Exposes `check-conflicts`, `decisions-for-path`, `list-decisions` to Claude Code and other MCP clients |
| `llm` | Forge-hosted Claude; picks the cheapest active model at runtime |

## Develop

```bash
npm install
npm test                      # unit + end-to-end loop with Forge mocked
npx forge login               # Atlassian API token
npx forge register            # replaces app.id in manifest.yml
npx forge deploy && npx forge install   # pick your developer site, Jira
```

Demo on a blank site: open any project → **Decisions** → **Load sample project**. It loads 5 decisions and creates 3 issues; "Migrate login to Firebase" gets the warning.

## Layout

```
src/index.js            resolver, trigger, Rovo/MCP action handlers
src/lib/match.js        stage 1 candidate search, path matching (pure)
src/lib/judge.js        stage 2 prompt + verdict parsing (pure)
src/lib/check.js        orchestration and caching
src/lib/store.js        KVS: decision:<id>, check:<issueKey>
src/lib/jira.js         Jira REST helpers
src/lib/sample.js       sample decisions and issues
src/frontend/*.jsx      UI Kit panel and project page
```
