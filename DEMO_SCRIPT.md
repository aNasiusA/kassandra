# Kassandra demo video script

Target length **4:00** (the hard limit is 5:00, so this leaves a minute of buffer). The voiceover is about 560 words, which is roughly 4 minutes at a calm pace.
The structure: myth → the modern version of the problem → **the warning on screen before 1:00** → where decisions come from → what happens next → Rovo and MCP → why it can be trusted → "Don't be Troy."

Reviewers decide fast. Show the payoff (the warning on a Jira ticket) early, then explain how it works.

---

## 0:00–0:30 · The prophetess nobody believed

**Screen:** dark title cards over a public-domain painting of Cassandra, for example Evelyn De Morgan's *Cassandra* (1898) on Wikimedia Commons. Slow zoom. No film clips.

> **VO:** In Greek myth, Cassandra could see the future. Her curse was that no one would believe her.
> She warned Troy about the wooden horse. They wheeled it through the gates anyway.
> Troy didn't fall because nobody knew. It fell because nobody listened.

**Card:** *Every team has a Troy.*

## 0:30–0:55 · The modern Troy

**Screen:** quick cuts. A Confluence meeting-notes page with a decision line highlighted, then the Jira board three months later, then a new ticket: **"Migrate login to Hermes"**.

> **VO:** Your team makes a decision in a meeting. It has good reasons: a contract, a security review, an outage you never want again.
> Three months later, someone opens a ticket that quietly undoes it. Nobody remembers why it was decided, and the person who knew has moved teams.
> Meet **Kassandra**: finally, a prophetess your team heeds.

**Card:** logo + *Kassandra: the prophetess your team finally heeds*

## 0:55–1:40 · The warning (the money shot)

**Screen:** open the issue *Migrate login to Hermes*. Scroll to the Kassandra panel. Hover over each part as you name it.

> **VO:** Here's that ticket. Kassandra has already checked it against every decision the team accepted.
> It found one: *Use Aegis ID for all customer login.* It quotes the line in the ticket that conflicts, explains why, and shows the team's original reasoning: a client contract requires SOC 2 and SAML single sign-on, and switching would mean a six-week security review.
> It also left a comment on the issue, so the warning reaches people who never open the panel.

**Screen:** cut to the comment. Then briefly open *Update password reset email copy*: no warning.

> **VO:** And a ticket that only touches login text? Nothing. Kassandra warns only when the work actually contradicts a decision.

## 1:40–2:30 · Decisions come from where you already make them

**Screen:** Confluence page *Architecture sync meeting notes* with a line like "Decision: all services publish events to the message bus instead of HTTP callbacks." Then the Jira **Decisions** page → **Proposed** tab.

> **VO:** Nobody wants to fill in another form. So Kassandra reads your meeting notes.
> Every few minutes it picks up recently edited notes pages in Confluence and finds the decisions in them, ignoring open questions and action items.
> Each one arrives as a *proposal*, with the exact quote from the notes and a link back to the page. Nothing is enforced until a person accepts it.

**Screen:** click **Accept**. Show the **Accepted** tab. Optionally show **Import from notes** for pasted text.

> **VO:** You can also paste notes or a page link, log a decision by hand, or ask Rovo to record one.

## 2:30–3:10 · What happens next: heed it, or change it

**Screen:** back on the Hermes issue → **Propose a change** → type "Customer login moves to Hermes Auth" and a reason ("The Acme contract ended") → **Send proposal**. Switch to the decision owner (or say you are the owner) → **Decisions → Proposed → Accept**. Show the old decision now under **History**, marked *superseded*.

> **VO:** Sometimes the decision *should* change. Kassandra doesn't block anyone. From the warning you can follow the decision, mark it as not a conflict, or propose a change.
> The proposal goes to the people who own the original decision. Only they can accept it. When they do, the old decision is superseded and the history stays: what changed, when and why.

## 3:10–3:40 · Rovo and coding agents

**Screen:** Rovo chat → Kassandra agent → "Does KAN-1 go against anything we decided?" → answer. Then a terminal with an MCP client connected to Kassandra: "Before I edit src/auth/login.ts, which decisions apply?" → it calls `decisions-for-path` and names the Aegis ID decision.

> **VO:** Kassandra is also a Rovo agent. Ask it whether a ticket goes against anything you decided, or why the team chose something.
> The same tools are exposed over MCP, so coding agents check the team's decisions before they write code, not after review.

## 3:40–4:00 · Why you can trust it, and the close

**Screen:** a simple diagram: *keywords + scope → shortlist → one narrow AI question per decision → warn only on a confident conflict*. Then the "Built on Forge" points as text.

> **VO:** Under the hood, a fast keyword and scope match makes a shortlist. Then Forge's built-in AI answers one narrow question per decision, and Kassandra warns only on a confident conflict. If the AI is unsure or unavailable, it stays quiet rather than crying wolf.
> It runs entirely on Atlassian Forge: no external servers and no API keys, and your data stays on your site.

**Card (hold 3 s):** *Kassandra. Don't be Troy.*

---

## Before recording

- [ ] **Use a clean site.** Install with the production installation link on a fresh free Atlassian site, or delete the old decisions on kassandra-dev. The old sample data there shows real vendor names, which the rules bar.
- [ ] Redeploy to production first if code changed: `npx forge deploy -e production`.
- [ ] Jira project → **Decisions → Load sample project.** Check that *Migrate login to Hermes* has the warning and the comment.
- [ ] Create the Confluence notes page about **6 minutes before** recording the notes scene, so the scan has already proposed it. Or use **Import from notes** with the page link and cut the wait.
- [ ] Proposals can only be accepted by the decision's owner. Record the accept step as the user who loaded the sample, or use a second account to make the hand-off visible.
- [ ] **MCP has not been tested end to end yet.** Before recording: an admin turns on the tools (admin.atlassian.com → Apps → Sites → your site → Connected apps → Kassandra → Tools), then `claude mcp add --transport http kassandra https://mcp.atlassian.com/forge/2651ce65-28fa-4cfa-87f8-0f928e558bfb` and `/mcp` to sign in. If it doesn't work in time, cut that half of the scene.
- [ ] Rovo: check the Kassandra agent appears in Rovo chat on the new site.

## Recording tips

- Record the screen at 1920×1080 with browser zoom around 125% so the panel text is readable. Hide bookmarks and personal tabs, and keep your email out of the frame.
- Record the voiceover separately, then cut the screen to it. Speed up waits; never show a loading spinner for more than a second.
- Add captions, since many reviewers watch muted.
- Use only royalty-free music, keep it low, and use public-domain or your own images for the myth section.
- Showing a third-party coding tool in the MCP scene is a judgment call under the no-third-party-trademarks rule. A plain terminal with the tool name out of frame is the safe option.
- Upload to YouTube as **Public** or **Unlisted**, check that it plays signed out, and paste the URL into Devpost's Project details.
