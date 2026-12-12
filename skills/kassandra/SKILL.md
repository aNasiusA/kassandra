---
name: kassandra
description: Check planned work and code changes against the decisions your team already made, recorded in Kassandra (a Jira/Confluence app). Use before starting a Jira ticket, before changing code in an area with known architecture decisions, when asked "why do we do X?", or before proposing to replace a library, provider, datastore, API style or process.
---

# Kassandra: respect the team's decisions

Kassandra keeps a team's decisions — what was decided, why, who decided and when — and exposes them as MCP tools.
In Greek myth, Cassandra's warnings went unheeded and Troy fell. Your job is to heed them.

## Tools

| Tool | Use it to | Input |
|---|---|---|
| `check-conflicts` | Check a Jira issue, or a description of work not yet ticketed, against accepted decisions | `issueKey` (e.g. `DEMO-12`), or `summary` and `description` |
| `decisions-for-path` | List decisions that apply to a file or directory before editing it | `path`, repo-relative (e.g. `src/auth/login.ts`) |
| `list-decisions` | Find decisions by topic and read their reasoning | `query` (e.g. `auth`), optional `status` |

All three return JSON text. `check-conflicts` returns `{ conflicts: [...], related: [...] }`; each item has the decision title,
the verdict, an explanation, and the team's reasoning.

## When to call them

1. **Before starting a ticket**: call `check-conflicts` with the issue key.
2. **Before editing code** in a directory you have not touched in this session: call `decisions-for-path` for it.
3. **Before proposing to swap a technology or pattern** (auth provider, database, API style, payment provider, feature-flag system, queue…):
   call `check-conflicts` with a one-line `summary` of the change.
4. **When the user asks why something is done a certain way**: call `list-decisions` with a short topic.

## What to do with the result

- **A conflict** means the planned work would reverse an accepted decision. Stop and tell the user, before writing code:
  name the decision, quote its reasoning, and say when it was made. Then offer the three ways forward:
  follow the decision, propose a change to it (in Jira, via the Kassandra panel), or explain why it does not apply.
  Do not quietly work around a decision.
- **Related** decisions are context, not blockers. Follow them where they apply, and mention them if they shaped your approach.
- **Nothing found** means no recorded decision covers it. Proceed normally.

Quote decisions by their exact title. Never invent a decision or its history; if the tools return nothing, say so.

## Setup

The Kassandra app must be installed on the Atlassian site, and a site or org admin must turn on its tools for external MCP
clients: Atlassian Administration → Apps → Sites → your site → Connected apps → Kassandra → Tools.

Claude Code:

```bash
claude mcp add --transport http kassandra https://mcp.atlassian.com/forge/2651ce65-28fa-4cfa-87f8-0f928e558bfb
```

Then run `/mcp` in Claude Code, connect, pick the site in the browser and approve. Other MCP clients: add the same URL as a
remote (HTTP) MCP server and complete the OAuth sign-in.
