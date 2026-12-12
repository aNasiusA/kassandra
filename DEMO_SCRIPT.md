# Kassandra demo video script

Target length **4:00** (the hard limit is 5:00, so this leaves a minute of buffer). The voiceover is about 550 words, which is roughly 4 minutes at a calm pace.

**The one message:** *your team already decided this, and here's why.* Kassandra puts that on the ticket before the rework.
Four proof points, in this order:

1. **It catches the conflict, and stays quiet otherwise.**
2. **No extra work for the team.** Decisions come from meeting notes; nothing counts until a person accepts it.
3. **It doesn't block anyone.** Propose a change, the owners accept, the history is kept.
4. **It works where people already are.** Rovo, and coding agents over MCP. This is the bonus category we enter (Best app with Atlassian MCP), so it gets a scene of its own.

Reviewers decide fast: the warning is on screen by **0:40**.

**How it's made:** no screen recording. `recording/stills.mjs` takes 4K screenshots of the real app (plus the position of every element the camera aims at), and the Remotion project in `recording/video/` animates them: camera moves, cursor, typing, spotlights, captions. Live screen capture gave browser bars and scroll jitter. Both folders stay local (git-ignored).

| Time | Scene | Footage |
|---|---|---|
| 0:00–0:20 | The prophetess nobody believed | Painting + title cards |
| 0:20–0:40 | The modern Troy | Notes page, then the new ticket |
| 0:40–1:25 | The warning | `recording/out/warning.mp4` + `warningTail.mp4` |
| 1:25–2:10 | Decisions from notes + Check an idea | `notes.mp4` + **new** Check-an-idea clip |
| 2:10–2:45 | Change your mind | `propose.mp4` |
| 2:45–3:35 | Rovo and the coding agent (MCP) | **new** Rovo + MCP clips |
| 3:35–4:00 | Why you can trust it, and the close | Diagram + end card |

---

## 0:00–0:20 · The prophetess nobody believed

**Screen:** dark title cards over a public-domain painting of Cassandra, for example Evelyn De Morgan's *Cassandra* (1898) on Wikimedia Commons. Slow zoom. No film clips.

> **VO:** Cassandra of Troy could see the future. Her curse was that no one believed her.
> She warned them about the wooden horse. They wheeled it in anyway. Troy didn't fall because nobody knew. It fell because nobody listened.

**Card:** *Every team has a Troy.*

## 0:20–0:40 · The modern Troy

**Screen:** quick cuts. A Confluence meeting-notes page with a decision line highlighted, then a new Jira ticket: **"Migrate login to Hermes"**.

> **VO:** Your team makes a decision in a meeting, for good reasons. Months later, someone opens a ticket that quietly undoes it, and the person who knew why has moved teams.
> Meet **Kassandra**: finally, a prophetess your team heeds.

**Card:** logo + *Kassandra: the prophetess your team finally heeds*

## 0:40–1:25 · The warning (the money shot)

**Footage:** Remotion scene `Warning` (built, 38 s). Shots: `hermes-top`, `hermes-panel`, `hermes-comment`, `reset-top`, `reset-panel`.
**Screen:** open *Migrate login to Hermes* → the panel: headline and quoted line, the reasoning, who decided and when, the three actions → the comment → *Update password reset email copy*: no conflicts.

> **VO:** Here's that ticket. Kassandra has already checked it against every decision the team accepted.
> It found one: *Use Aegis ID for all customer login.* It quotes the line in the ticket that conflicts, and shows the team's own reasoning: a client contract requires SOC 2 and single sign-on, and switching means a six-week security review.
> It also comments on the issue, so the warning reaches people who never open the panel.
> And a ticket that only changes login text? Nothing. Kassandra speaks up only when the work actually contradicts a decision.

## 1:25–2:10 · Decisions come from where you already make them

**Footage:** Remotion scenes `Notes` (shots `notes-import`, `notes-proposed`, `notes-accepted`) and `Idea` (built, 12 s). The notes are pasted: the Confluence page on the demo site names third-party products, so it stays out of the video.
**Screen:** Confluence page *Architecture sync meeting notes* with "Decision: all services publish events to the message bus instead of HTTP callbacks." → Jira **Decisions** → **Proposed** tab → **Accept** → **Accepted** tab. Then **Check an idea** → type "Add an HTTP callback from Orders to Shipping when an order is paid" → the event-bus decision is flagged.

> **VO:** Nobody wants another form to fill in. So Kassandra reads your meeting notes. Every few minutes it picks up new notes in Confluence, or you paste them in, and it finds the decisions, ignoring open questions and action items.
> Each one arrives as a proposal, with the exact quote and a link back to the page. Nothing is enforced until a person accepts it.
> And before a ticket even exists, you can check an idea: describe the planned work, and Kassandra tells you which decision it would undo.

## 2:10–2:45 · Heed it, or change it

**Footage:** Remotion scene `Propose` (shots `propose-form`, `propose-sent`, `propose-comment`, `propose-proposed`, `propose-history`).
**Screen:** Hermes issue → **Propose a change** → "Customer login moves to Hermes Auth", reason "The Acme contract ended, so SOC 2 + SAML via Aegis ID is no longer required." → **Send proposal** → **Decisions → Proposed → Accept** → **History** shows the old decision *superseded*.

> **VO:** Sometimes the decision *should* change. Kassandra doesn't block anyone. You can follow the decision, mark it as not a conflict, or propose a change.
> The proposal is posted on the issue and mentions the decision's owners, so they're notified. Only they can accept it. The old decision is superseded, and the history stays: what changed, when and why.

## 2:45–3:35 · Rovo and coding agents

**Footage:** new Rovo clip (about 15 s), then new MCP clip (about 35 s).
**Screen 1 (Remotion scene `Rovo`, still `rovo-summary`):** PLAT-10 ("Add GraphQL endpoint for the partner dashboard") with Rovo's built-in AI summary, which repeats Kassandra's warning ("@Kassandra noted this contradicts the team decision…"). Rovo chat isn't available on the demo site, so the Kassandra Rovo agent is mentioned in the submission text only, not claimed on screen.
**Screen 2 (Remotion scene `Mcp`, built from a real run in `recording/agent-demo/transcript.jsonl`):** a plain terminal with a coding agent connected to Kassandra over MCP. Prompt: "Add Coinpurse as a second payment provider in src/payments/checkout.ts, as a fallback when Obol Pay is down." Before editing, the agent calls `decisions-for-path` and `check-conflicts`, gets a conflict with "Obol Pay is our only payment provider", quotes the decision and its reasoning, and stops with three ways forward instead of writing the code.

> **VO:** And because the warning lives on the ticket, Rovo's own summary repeats it. Anyone who skims the ticket sees the conflict.
> Kassandra's checks are also exposed over Atlassian's MCP server, so coding agents ask before they write code.
> Asked to add a second payment provider, the agent checks the team's decisions first, finds that Obol Pay is the only one allowed, and stops to ask.

**If MCP is not working on the recording site:** cut Screen 2 and the last two VO sentences, extend the Rovo clip, and remove the MCP bonus claim from the submission.

## 3:35–4:00 · Why you can trust it, and the close

**Screen:** a simple diagram: *keywords + scope → shortlist → one narrow AI question per decision → warn only on a confident conflict*. Then "Runs on Atlassian Forge · no external servers · no API keys" as text.

> **VO:** A fast keyword and scope match makes a shortlist. Then Forge's built-in AI answers one narrow question per decision, and Kassandra warns only on a confident conflict. If the AI is unsure or unavailable, it stays quiet rather than crying wolf.
> It runs entirely on Atlassian Forge: no external servers, no API keys, and your data stays on your site.

**Card (hold 3 s):** *Kassandra. Don't be Troy.*

---

## Before recording

- [ ] **Use a clean site.** Install with the production installation link on a fresh free Atlassian site, or delete the old decisions on kassandra-dev. The old sample data there shows real vendor names, which the rules bar.
- [ ] Redeploy to production first if code changed: `npx forge deploy -e production`.
- [ ] Jira project → **Decisions → Load sample project.** Check that *Migrate login to Hermes* has the warning, and that the comment mentions the owner.
- [ ] **Check the existing clips** in `recording/out/`. `warning-partial.mp4` and `warning-error.png` are from a failed take: confirm `warning.mp4` is the clean one, and that all clips come from a site with only the made-up vendors.
- [ ] Create the Confluence notes page about **6 minutes before** recording the notes scene, so the scan has already proposed it. Or use **Import from notes** with the page link and cut the wait.
- [ ] Proposals can only be accepted by the decision's owner. Record the accept step as the user who loaded the sample, or use a second account to make the hand-off visible.
- [ ] **Test MCP end to end before anything else**, since the bonus depends on it: an admin turns on the tools (admin.atlassian.com → Apps → Sites → your site → Connected apps → Kassandra → Tools), then `claude mcp add --transport http kassandra https://mcp.atlassian.com/forge/2651ce65-28fa-4cfa-87f8-0f928e558bfb` and `/mcp` to sign in. Load `skills/kassandra/SKILL.md` so the agent checks decisions before editing. Rehearse the prompt until it calls `decisions-for-path` unprompted.
- [ ] Rovo: check the Kassandra agent appears in Rovo chat on the new site.

## New clips to record

1. **Check an idea** (about 15 s): Decisions page → Check an idea → type the HTTP-callback idea → result with the event-bus decision.
2. **Rovo** (about 15 s): the KAN-1 question and the answer.
3. **MCP** (about 35 s): the terminal scene above. Speed up the agent's thinking time.

## Recording tips

- Record the screen at 1920×1080 with browser zoom around 125% so the panel text is readable. Hide bookmarks and personal tabs, and keep your email out of the frame.
- Record the voiceover separately, then cut the screen to it. Speed up waits; never show a loading spinner for more than a second.
- Add captions, since many reviewers watch muted.
- Use only royalty-free music, keep it low, and use public-domain or your own images for the myth section.
- Showing a third-party coding tool in the MCP scene is a judgment call under the no-third-party-trademarks rule. A plain terminal with the tool name and logo out of frame is the safe option.
- Upload to YouTube as **Public** or **Unlisted**, check that it plays signed out, and paste the URL into Devpost's Project details.
