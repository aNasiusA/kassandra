# Codegeist 2026 submission — draft answers

Draft text for each field of the Devpost form (submission 1320630). Deadline: **Tue 22 Dec 2026, 12:00 pm PST**.
Fields marked **YOU** are personal or attestations; fill those in yourself.

---

## Step 1 — Project overview

**Project name** (≤ 60 chars)
> Kassandra: the prophetess your team finally heeds

Alternative: "Kassandra: finally, a prophetess teams listen to" (48 chars).

**Elevator pitch** (≤ 200 chars)
> Cassandra warned Troy and nobody listened. Kassandra remembers every decision your team made, and why, and warns on the Jira ticket before new work undoes it. Don't be Troy.

(173 of 200 characters.)

**Thumbnail**: 3:2 image, still to make (a screenshot of the issue-panel warning works well).

---

## Step 2 — Project details (public)

**About the project** (Markdown)

```markdown
## Inspiration
In Greek myth, Cassandra of Troy could see the future, but she was cursed so that no one would believe her. She warned the
Trojans about the wooden horse. They wheeled it in anyway, and Troy fell.

Software teams have their own Cassandras: the decisions they already made. Six months ago the team chose a login provider
for a contract reason, wrote it down in a meeting note, and moved on. Today someone files "migrate login to another provider".
The ticket looks harmless, gets planned, gets built, and the reason only resurfaces in review or in an incident. The warning
existed all along. Nobody heeded it.

Kassandra is the prophetess with the curse lifted. It remembers what the team decided and why, and it speaks up at the
moment it matters: on the Jira ticket, in Rovo, and in the coding agent, before the horse is inside the walls.
Being believed is the whole point, so every warning shows its evidence: the decision, the reasoning, who made it and when,
and the meeting note it came from. Don't be Troy.

## What it does
Kassandra is the memory of a team's decisions, wired into the places where work starts.

- **Captures decisions where they are made.** Every five minutes it scans recently edited Confluence meeting notes and proposes
  the decisions it finds, with the line from the notes that records each one and a link back to the page. Open questions and
  action items are left out. Notes can also be pasted in, or handed to the Rovo agent.
- **Nothing is enforced until a person accepts it.** Extracted decisions arrive as *Proposed*; the page owner accepts or rejects them.
- **Warns before rework.** When a Jira issue is created or edited, Kassandra checks it against accepted decisions. The issue panel
  shows the decision it would undo, why it was made, who decided and when, and a comment is posted once.
- **Resolves, not just alerts.** Follow the decision, dismiss the warning, or propose a change, which goes to the decision's owners.
  Accepting a proposal supersedes the old decision, and every issue that was checked against it is re-checked.
- **Reaches coding agents.** Through Rovo MCP, Claude Code or any MCP client can ask "does this planned change conflict with
  anything?" or "which decisions apply to `src/auth/**`?" before writing code.

## How we built it
A Forge app (Node 22, UI Kit) with an issue panel, a project page, a Jira issue trigger, a scheduled trigger, a Rovo agent
with five actions, and a Rovo MCP server exposing three of them.

Conflict detection runs in two stages so it stays cheap and avoids false alarms:
1. A keyword, synonym and scope search narrows all accepted decisions to at most five candidates. No LLM involved.
2. Forge-hosted Claude is asked one narrow question per candidate: *does this work go against this one decision?* Only a
   confident "conflict" (≥ 0.6) raises a warning. If the model fails, the decision is shown as related context, never as a conflict.

Checks are cached by a hash of the issue content and of the accepted decision set, so editing an unrelated field costs no LLM calls,
while changing a decision re-checks the issues it affects. The app picks the cheapest active Forge model at runtime instead of
hard-coding a model ID.

## Challenges we ran into
- **Storage is per installation.** The app is installed in both Jira and Confluence. Our first version extracted decisions from a
  Confluence page trigger — and they were saved in the Confluence installation's storage, invisible to Jira. We moved extraction
  into a Jira-side scheduled scan of recent Confluence pages.
- **The same trap, a second time, in MCP.** Testing with a real coding agent, every MCP tool returned an empty list: Rovo MCP runs
  the app's actions in the Confluence installation, whose storage has no decisions. Now the Jira installation publishes a compact
  copy of the decisions to a Jira app property whenever they change, and actions that run outside Jira read that copy (and refuse
  to save anywhere but Jira). After the fix, the agent found the payment decision and stopped before writing code.
- **Keeping the model honest.** Extraction prompts had to separate "we agreed" from "we discussed" and "Sam will do X". We keep
  only confident results, quote the evidence, and skip decisions the team already has.
- **Issues the app creates don't fire its own trigger** (`ignoreSelf`), so the sample project creates issues as the user and runs
  the check directly.

## What we learned
Cassandra's problem was never foresight; it was credibility. A warning without its reasons is easy to ignore, so Kassandra
never says "no" on its own authority: it quotes the team's own decision and lets the team follow it, change it, or dismiss it.
We also learned that the useful unit is not the warning but the *decision lifecycle*: proposed → accepted → superseded, with owners, evidence and
history. Once that exists, Jira, Confluence, Rovo and MCP are just different doors into it.

## What's next
Pulling decisions from Jira comments and Bitbucket PR discussions, and publishing decisions into Teamwork Graph so other apps
and agents can use them.
```

**Built with** (tags)
> forge, atlassian-forge, jira, confluence, rovo, rovo-mcp, forge-llm, forge-kvs, ui-kit, react, javascript, node.js, claude

**"Try it out" links**
- https://github.com/aNasiusA/kassandra (saved on Devpost). The installation link is too long and signed to belong here; it goes in the Additional info field below.

**Demo video URL** — YouTube, public, under 5 minutes. **YOU**: paste the URL after uploading.
The video is 3:30, rendered from `recording/video/out/kassandra-demo-music.mp4` (screenshots animated with Remotion, your own voice, original synthesised music). The running order and voiceover are in [DEMO_SCRIPT.md](DEMO_SCRIPT.md).
The sample data uses made-up vendors (Aegis ID, Hermes, Obol Pay, Beacon), as the rules bar third-party trademarks in the video. The coding agent is shown as a plain terminal, with no product name or logo.

---

## Step 3 — Additional info (for judges)

**Submitter type** — **YOU** (Individual / Team / Organization)
**Country of residence** — **YOU**
**Canadian province** — **YOU** ("N/A" if not in Canada)
**Organization name** — **YOU** ("N/A" if none)

**Start date**
> 25 November 2026 (first commit). Change it if you started earlier.

**New or existing?**
> New

**Installation link** — saved on Devpost. Production version 3.x (the shared-decisions fix added two scopes, so it is a major version), sharing with anyone, Jira and Confluence. Before submitting, open the link once in a private window to check it offers version 3. To get it again: developer console → Kassandra → Distribution → Installation link. "Generate new link" invalidates the old one, so update Devpost if you press it. Redeploy to production (`npx forge deploy -e production`) before judging so judges get the latest code.

**Testing instructions**

```text
Requirements: a Jira Cloud site with Confluence on the same site (a free Atlassian developer site works).

1. Install the app with the installation link. Install it into BOTH Jira and Confluence on the same site and approve the scopes.
   Jira alone works for conflict detection; Confluence is needed for decisions from meeting notes.
2. In any Jira space, open the "Decisions" page in the space navigation (or under "More" if it is hidden). Software, business and Jira Service Management spaces all work. A brand-new site may ask you to create a first space before showing Jira.
3. Click "Load sample project". This adds 5 accepted decisions and creates 3 issues.
   The issue "Migrate login to Hermes" gets a warning in the Kassandra issue panel and a comment. In a service space the comment is an internal note (customers do not see it), and the panel sits in the request view's side column or behind the apps icon.
4. In the panel, try "Propose a change". On the Decisions page, Proposed tab, accept it as the decision owner
   (the user who loaded the sample). The old decision becomes Superseded.
5. Meeting notes: in Confluence, create a page titled e.g. "Architecture sync meeting notes" with a line such as
   "Decision: we agreed that all services publish events to the message bus instead of HTTP callbacks."
   Within about 5 minutes the decision appears on the Decisions page, Proposed tab, linked to the page.
   To skip the wait, paste the page link into "Import from notes" on the Decisions page.
6. Check an idea: on the Decisions page, click "Check an idea" and describe planned work, e.g. "Add an HTTP callback from Orders to Shipping when an order is paid". It shows any conflict and the team's reasoning without creating a ticket.
7. Rovo (needs Rovo chat turned on for the site): open Rovo chat, pick the Kassandra agent, and ask
   "Does the issue 'Add GraphQL endpoint for the partner dashboard' go against anything we decided?". It names the
   "REST for public API, no GraphQL" decision. Rovo's own issue summary also repeats Kassandra's warning.
8. MCP (the app must be installed in Jira; MCP calls run in the Confluence installation and read the decisions Jira publishes,
   refreshed within 5 minutes of install): a site admin turns on the app's tools for external clients (Atlassian Administration > Apps > Sites > your site > Connected apps > Kassandra > Tools). Then in Claude Code: claude mcp add --transport http kassandra https://mcp.atlassian.com/forge/2651ce65-28fa-4cfa-87f8-0f928e558bfb and run /mcp to sign in. Tools: check-conflicts, decisions-for-path, list-decisions. The skill file skills/kassandra/SKILL.md in the repository tells the agent when to use them.
   Try: "Add Coinpurse as a second payment provider in src/payments/checkout.ts". The agent finds "Obol Pay is our only
   payment provider" and stops to ask.

No credentials or third-party services are needed. The AI runs on Forge LLM (no external API keys).
```

**App ID**
> ari:cloud:ecosystem::app/2651ce65-28fa-4cfa-87f8-0f928e558bfb

**How it meets the technology requirement**

```text
Built entirely on Atlassian Forge (manifest, Node 22 runtime, UI Kit, Forge KVS storage, Forge LLM), integrating with:
- Jira: issue panel (the warning and resolve actions), project page (the decision log), an issue created/updated trigger that runs
  the conflict check, and the Jira REST API for reading issues, posting comments and creating sample issues.
- Confluence: the Confluence REST API, read by a Forge scheduled trigger that finds recent meeting notes and extracts decisions.
- Rovo: a Rovo agent ("Kassandra") with five actions — check-conflicts, decisions-for-path, list-decisions, log-decision —
  plus extract-decisions for meeting notes.
- Rovo MCP: the rovo:mcp module exposes check-conflicts, decisions-for-path and list-decisions to external agents such as Claude Code.
- Forge LLM: Claude, chosen at runtime as the cheapest active model, judges conflicts and extracts decisions from notes.
```

**Category**
> Apps for Software Teams

**Why this track**

```text
The cost Kassandra removes is engineering rework: tickets and code changes that reverse a decision the team already made for a
reason. It works where software teams work — Jira issues, Confluence meeting notes, Rovo, and coding agents over MCP — and gives
developers the context ("we chose X because of Y, decided by Z") at the moment they pick up the work, not after review.
```

**Bonus prize**
> Best app with Atlassian MCP (only one bonus can be won; this is Kassandra's most distinctive angle)

**Experience building with Forge** — **YOU**: personal. Material from this build:
- Worked well: Forge LLM without API keys; UI Kit for fast native panels; one manifest wiring Jira, Confluence, Rovo and MCP; `forge logs` and the linter's scope checks.
- Struggled with: storage being per installation in a multi-product app, found only by testing live (twice: Confluence page events, then Rovo MCP running actions in the Confluence installation); CommonJS packages under `"type": "module"` needing a default-export unwrap; `ignoreSelf` hiding the app's own sample issues; major-version bumps and re-consent on every scope change.
- Would improve: shared storage for one app across products on a site, or clear docs on it; a local emulator for triggers; a faster-than-5-minute schedule or Confluence events reachable from the Jira installation.

**AI tools used** — **YOU**: confirm. At least Claude Code (Anthropic) for development, and Claude via Forge LLM inside the app.

**Skills / likely to use Forge again** — **YOU**

**Eligibility checkboxes (3)** — **YOU**: these are your own attestations.
