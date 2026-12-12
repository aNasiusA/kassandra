# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Kassandra is an Atlassian Forge app for Jira (runtime `nodejs22.x`). It stores the team's decisions and warns on a Jira issue when the planned work contradicts an accepted decision. `manifest.yml` wires all modules: issue panel, project page ("Decisions"), issue create/update trigger, Rovo agent, Rovo actions (also exposed as `rovo:mcp` tools), and the Forge-hosted LLM.

## Commands

```bash
npm test                                                   # all tests (Forge modules mocked, no site needed)
node --test --experimental-test-module-mocks test/match.test.js        # one file
node --test --experimental-test-module-mocks --test-name-pattern="Aegis" test/*.test.js   # one test by name
npx forge deploy && npx forge install --upgrade            # same as `npm run deploy`
npx forge tunnel                                           # live-reload against a dev site
npx forge logs                                             # trigger/resolver console output
```

There is no lint or build script; Forge bundles `src/` itself on deploy. `--experimental-test-module-mocks` is required because `test/flow.test.js` uses `mock.module`.

## Architecture

Pipeline: **Detect → Warn → Resolve**.

- **Stage 1, `src/lib/match.js`** (pure, no Forge imports): tokenises the issue, expands via a hand-written `SYNONYMS` map, applies decision `scope` (projects exclude; components/labels boost), and returns at most 5 candidates scoring ≥ 2. Also `decisionsForPath` (path-glob scope for coding agents), `contentHash` (issue content) and `decisionsVersion` (hash of the accepted decision set).
- **Stage 2, `src/lib/judge.js`** (pure): one narrow LLM question per candidate, JSON verdict `conflict|related|unrelated`. Only `conflict` with confidence ≥ `CONFLICT_THRESHOLD` (0.6) is a warning. If the LLM call fails or the reply doesn't parse, the result degrades to `related` with `judgedBy: 'keywords'` — never a false conflict. The `chat` function is injected so it is testable without Forge.
- **`src/lib/llm.js`**: wraps `@forge/llm`; picks the cheapest active model (haiku < sonnet < opus) at runtime instead of a hard-coded ID.
- **`src/lib/check.js`**: orchestration and caching. A stored check is reused only while both `contentHash(issue)` and `decisionsVersion(accepted decisions)` are unchanged. `resolutions` and `commented` carry over across re-checks so dismissed warnings stay dismissed and each conflict is commented on once. `currentCheck` (used by the panel) re-runs when decisions changed, because decision edits don't fire the issue trigger.
- **`src/lib/store.js`**: Forge KVS. Keys `decision:<id>` and `check:<issueKey>`. Statuses: `proposed | accepted | superseded | rejected`. Only `accepted` decisions are checked against.
- **`src/lib/jira.js`**: REST helpers; converts ADF ↔ plain text. Reads/comments use `asApp`; `createIssue` uses `asUser` by default because the trigger has `ignoreSelf: true` and would never see app-created issues.
- **`src/index.js`**: everything Forge invokes — the UI resolver (`handler`), the trigger (`onIssueEvent`), and Rovo/MCP action handlers (`action*`). Handler names must match `function:` entries in `manifest.yml`. Resolver rules that matter:
  - Only a decision's `owners` may edit/delete it; edits touch only `title, statement, rationale, keywords, scope`.
  - Proposals are accepted/rejected only by owners of the decision they supersede; accepting marks the old one `superseded`.
  - A rejected proposal reopens the original warning in the panel.
  - `loadSample` runs `checkAndComment` itself, since the trigger ignores app-created issues.
- **Decisions from meeting notes**: `src/lib/extract.js` (pure prompt + parsing; drops confidence < 0.6 and titles matching existing non-rejected decisions) → `src/lib/notes.js` (saves results as **Proposed**, with `evidence` quote and `source`). Entry points: resolver `importNotes` (pasted text or a Confluence page link), the Rovo action `extract-decisions`, and the `notes-scan` scheduled trigger (`onNotesScan`, every 5 min) which searches Confluence for recently edited pages (CQL, 30-min lookback) with notes-like titles. A page is sent to the LLM only when its hash changed since the last run (`notes:confluence:<pageId>` in KVS) and it contains decision words. Scan-found decisions are owned by the page owner, hand-imported ones by the importer.
- **Forge storage is per installation.** The app is installed in both Jira and Confluence on a site, and each install has its own KVS. Everything that saves decisions must run in the Jira install, which is why notes come in through a Jira-side scan rather than Confluence page events; `onNotesScan` returns early when `installContext` isn't a Jira one. The mocked tests share one store and cannot catch this.
- **Agent actions can run outside Jira.** Rovo MCP runs the actions in the Confluence installation, whose storage is empty. `src/lib/shared.js` handles it: every decision write in `store.js` (and each notes scan) publishes a compact copy to the Jira app property `kassandra-decisions`; actions whose `installContext` isn't Jira read that copy (`readSharedDecisions`; the property value comes back as a JSON string), and `log-decision` / `extract-decisions` refuse to save there. `test/flow.test.js` covers this with a Confluence `installContext`.
- **Frontend** `src/frontend/{panel,decisions}.jsx`: UI Kit (`@forge/react`, `render: native`), talking to the resolver via `invoke` from `@forge/bridge`.
- **Rovo agent prompt**: `src/agent-prompt.txt` (served as a resource).

## Conventions and gotchas

- `package.json` is `"type": "module"`, but `@forge/resolver` and `@forge/api` are CommonJS: unwrap with `Module.default ?? Module` (see `index.js`, `jira.js`). Keep this when adding imports from those packages.
- `test/flow.test.js` mocks `@forge/kvs`, `@forge/api`, `@forge/llm`, `@forge/resolver` with `namedExports`/`defaultExport` (not the newer `exports` option) and then dynamically imports `src/index.js`. Its `asApp`/`asUser` mocks throw on unexpected calls, so using the wrong client fails tests. New Forge calls need matching mock routes.
- The mock LLM asserts the cheapest model (`haiku-x`) is chosen and only reports a conflict for the Aegis ID decision vs. Hermes work; sample data lives in `src/lib/sample.js` and uses made-up vendor names (Aegis ID, Hermes, Obol Pay, Beacon) so demos show no third-party trademarks and is shared by tests and the "Load sample project" button.
- Demo: on a Jira site, open a project → **Decisions** → **Load sample project**; the "Migrate login to Hermes" issue gets the warning.
