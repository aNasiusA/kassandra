import ResolverModule from '@forge/resolver';
import { checkIssue, currentCheck, openWarnings } from './lib/check.js';
import { listDecisions, getDecision, saveDecision, setStatus, getCheck, saveCheck, deleteDecision, publish } from './lib/store.js';
import { getIssue, addComment, createIssue } from './lib/jira.js';
import { decisionsForPath, findCandidates } from './lib/match.js';
import { judgeCandidates, isWarning } from './lib/judge.js';
import { ask } from './lib/llm.js';
import { SAMPLE_DECISIONS, SAMPLE_ISSUES } from './lib/sample.js';
import { importNotes, importConfluencePage, scanRecentPages } from './lib/notes.js';
import { pageIdFrom } from './lib/confluence.js';
import { inJira, readSharedDecisions } from './lib/shared.js';

// ---------- UI resolver (issue panel + admin page) ----------
// @forge/resolver is CommonJS. With "type": "module" the bundler hands us module.exports, not the class.
const Resolver = ResolverModule.default ?? ResolverModule;
const resolver = new Resolver();

resolver.define('getPanel', async ({ payload, context }) => {
  const issueKey = payload.issueKey || context.extension.issue.key;
  const check = await currentCheck(issueKey);
  return panelState(check);
});

resolver.define('recheck', async ({ payload, context }) => {
  const check = await checkIssue(payload.issueKey || context.extension.issue.key, { force: true });
  return panelState(check);
});

// What the issue panel shows. Proposals carry their live status, because an owner accepts or
// rejects them elsewhere (the Decisions page). A rejected proposal means the original decision
// still stands, so its warning opens again.
async function panelState(check) {
  const proposals = await Promise.all(
    Object.entries(check.resolutions || {})
      .filter(([, r]) => r.action === 'propose' && r.proposalId)
      .map(async ([decisionId, r]) => {
        const [original, proposal] = await Promise.all([getDecision(decisionId), getDecision(r.proposalId)]);
        return {
          decisionId,
          proposalId: r.proposalId,
          decisionTitle: original?.title || 'a past decision',
          statement: proposal?.statement || '',
          owners: original?.owners || [],
          status: proposal?.status || 'missing',
          at: r.at,
        };
      }),
  );
  const rejected = new Set(proposals.filter((p) => p.status === 'rejected').map((p) => p.decisionId));
  const warnings = (check.results || []).filter((r) => r.warning && (!check.resolutions?.[r.decisionId] || rejected.has(r.decisionId)));
  return { check, warnings, proposals };
}

const shortTitle = (text) => {
  const t = String(text || '').trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '');
  return t.length <= 80 ? t : `${t.slice(0, 77).replace(/\s+\S*$/, '')}…`;
};

// Resolve: follow | dismiss | propose
resolver.define('resolve', async ({ payload, context }) => {
  const { issueKey, decisionId, action, note } = payload;
  const actor = context.accountId;
  const check = await getCheck(issueKey);
  if (!check) throw new Error('Run a check first.');
  const decision = await getDecision(decisionId);
  let proposal = null;

  if (action === 'propose') {
    // A proposed replacement that the decision owners accept or reject.
    proposal = await saveDecision(
      {
        // Name the new decision after what it says. "Revisit: <old title>" read as the old decision
        // and stacked up ("Revisit: Revisit: ...") when a replacement was itself replaced.
        title: payload.title || shortTitle(payload.statement || note) || `Change to ${decision.title}`,
        statement: payload.statement || note || '',
        rationale: note || '',
        keywords: decision.keywords,
        scope: decision.scope,
        status: 'proposed',
        supersedes: decision.id,
        source: { type: 'jira', ref: issueKey },
      },
      actor,
    );
    const owners = (decision.owners || []).map((o) => `[~accountid:${o}]`).join(' ');
    await addComment(
      issueKey,
      `This issue goes against the decision "${decision.title}". A change to that decision has been proposed.\n\nProposed: ${proposal.statement}\n\nDecision owners ${owners || '(none set)'} can accept or reject it in the Kassandra panel.`,
    );
  } else if (action === 'follow') {
    await addComment(issueKey, `The team will follow the decision "${decision.title}". ${note || ''}`.trim());
  }

  check.resolutions[decisionId] = { action, note: note || '', by: actor, at: new Date().toISOString(), proposalId: proposal?.id || null };
  await saveCheck(issueKey, check);
  return { ...(await panelState(check)), proposal };
});

resolver.define('listDecisions', async ({ payload }) => listDecisions(payload || {}));

const EDITABLE = ['title', 'statement', 'rationale', 'keywords', 'scope'];
const isOwner = (decision, accountId) => Boolean(accountId) && (decision.owners || []).includes(accountId);

// Create, or edit when an id is given. Only owners may edit, and an edit changes what the decision
// says and where it applies, never its status, owners or history: those go through setStatus.
resolver.define('saveDecision', async ({ payload, context }) => {
  if (!payload?.id) return saveDecision(payload || {}, context.accountId);
  const existing = await getDecision(payload.id);
  if (!existing) throw new Error('That decision no longer exists.');
  if (!isOwner(existing, context.accountId)) throw new Error(`Only the owners of "${existing.title}" can edit it.`);
  const edits = Object.fromEntries(EDITABLE.filter((k) => payload[k] !== undefined).map((k) => [k, payload[k]]));
  if (edits.scope) edits.scope = { ...existing.scope, ...edits.scope };
  return saveDecision({ ...existing, ...edits }, context.accountId);
});

resolver.define('deleteDecision', async ({ payload, context }) => {
  const existing = await getDecision(payload?.id);
  if (!existing) throw new Error('That decision no longer exists.');
  if (!isOwner(existing, context.accountId)) throw new Error(`Only the owners of "${existing.title}" can delete it.`);
  await deleteDecision(existing.id);
  return { deleted: existing.id };
});

// Accepting a proposal supersedes the decision it replaces. Only the people who own the outcome may
// decide: owners of the superseded decision, or the proposal's own owners if it replaces nothing.
resolver.define('setStatus', async ({ payload, context }) => {
  const { id, status } = payload || {};
  if (!['accepted', 'rejected'].includes(status)) throw new Error(`Proposals can only be accepted or rejected, not "${status}".`);
  const proposal = await getDecision(id);
  if (!proposal) throw new Error('That decision no longer exists.');
  if (proposal.status !== 'proposed') throw new Error(`"${proposal.title}" is already ${proposal.status}; only proposed decisions can be accepted or rejected.`);

  const replaced = proposal.supersedes ? await getDecision(proposal.supersedes) : null;
  const deciders = replaced ? replaced.owners || [] : proposal.owners || [];
  if (!context?.accountId || !deciders.includes(context.accountId)) {
    throw new Error(
      replaced
        ? `Only the owners of "${replaced.title}" can ${status === 'accepted' ? 'accept' : 'reject'} a proposal to replace it.`
        : `Only the owners of "${proposal.title}" can ${status === 'accepted' ? 'accept' : 'reject'} it.`,
    );
  }

  const d = await setStatus(id, status);
  if (status === 'accepted' && replaced) await setStatus(replaced.id, 'superseded', { supersededBy: d.id });
  return d;
});

resolver.define('loadSample', async ({ payload, context }) => {
  const existing = await listDecisions();
  const titles = new Set(existing.map((d) => d.title));
  let added = 0;
  for (const d of SAMPLE_DECISIONS) {
    if (!titles.has(d.title)) { await saveDecision({ ...d, status: 'accepted', source: { type: 'sample' } }, context.accountId); added++; }
  }
  const created = [];
  if (payload?.projectKey) {
    for (const i of SAMPLE_ISSUES) {
      const issue = await createIssue(payload.projectKey, i.summary, i.description);
      created.push(issue.key);
    }
    // Jira treats these issues as the app's own work, so the trigger (ignoreSelf) never sees
    // them being created. Run the same check-and-comment step here instead.
    const done = await Promise.allSettled(created.map((key) => checkAndComment(key)));
    done.forEach((r, i) => { if (r.status === 'rejected') console.error(`Kassandra sample check failed for ${created[i]}:`, r.reason?.message || r.reason); });
  }
  return { decisions: SAMPLE_DECISIONS.length, added, issues: created };
});

// Import from meeting notes: a Confluence page link, or pasted text. The caller owns what is found,
// so they accept or reject each decision on the Proposed tab.
resolver.define('checkIdea', async ({ payload, context }) => {
  const text = String(payload?.text || '').trim();
  if (!text) throw new Error('Describe the planned work first.');
  // First line reads as the summary, the rest as the description, like a ticket.
  const [summary, ...rest] = text.split('\n');
  return checkIdea({ summary, description: rest.join('\n'), projectKey: context.extension?.project?.key });
});

resolver.define('importNotes', async ({ payload, context }) => {
  const input = String(payload?.input || '').trim();
  const pageId = pageIdFrom(input);
  if (pageId && input.length < 400) {
    const r = await importConfluencePage(pageId, { actorId: context.accountId, force: true });
    return { decisions: r.decisions, from: r.page.title };
  }
  const decisions = await importNotes({ text: input, source: { type: 'notes' }, owners: context.accountId ? [context.accountId] : [] });
  return { decisions, from: 'the pasted notes' };
});

export const handler = resolver.getDefinitions();

// ---------- Trigger: issue created / updated ----------
export async function onIssueEvent(event) {
  const key = event.issue?.key;
  console.log(`Kassandra trigger: ${event.eventType || 'issue event'} on ${key || '(no key)'}`);
  if (!key) return;
  await checkAndComment(key);
}

// Check an issue and post one Jira comment per conflict not announced before.
async function checkAndComment(key) {
  const check = await checkIssue(key);
  console.log(`Kassandra check ${key}: ${check.results?.length ?? 0} candidates, ${openWarnings(check).length} warnings`,
    JSON.stringify((check.results || []).map((r) => ({ id: r.decisionId, verdict: r.verdict, confidence: r.confidence, by: r.judgedBy, error: r.error }))));
  // Comment once per newly found conflict, so the warning is seen even outside the panel.
  const commented = new Set(check.commented || []);
  const fresh = openWarnings(check).filter((r) => !commented.has(r.decisionId));
  for (const w of fresh) {
    await addComment(
      key,
      `This may go against the team decision "${w.decision.title}" (decided ${w.decision.decidedAt?.slice(0, 10) || 'earlier'}).\n\n${w.explanation}\n\nOpen the Kassandra panel on this issue to follow the decision, propose a change, or dismiss.`,
    );
    commented.add(w.decisionId);
  }
  if (fresh.length) await saveCheck(key, { ...check, commented: [...commented] });
}

// ---------- Scheduled: scan Confluence for new meeting notes ----------
// Meeting notes become Proposed decisions owned by the page owner. Pages that do not look like
// notes with a decision in them, and pages that have not changed, cost no LLM call.
// The app is installed in Jira and Confluence, and each installation runs this trigger with its own
// storage. Only the Jira one may save, or decisions land where the Jira pages never see them.
export async function onNotesScan(event, context) {
  const install = String(context?.installContext || event?.context?.installContext || '');
  if (install && !install.includes(':jira:')) {
    console.log(`Kassandra notes scan: skipped outside Jira (${install})`);
    return;
  }
  const r = await scanRecentPages();
  // Also refreshes the shared copy, so a site upgraded from an older version gets one without an edit.
  await publish();
  console.log(`Kassandra notes scan (${install || 'install unknown'}): ${JSON.stringify(r)}`);
}

// ---------- Rovo actions (also exposed as MCP tools) ----------
const toText = (o) => JSON.stringify(o, null, 2);

// Free-text check: planned work that has no ticket yet (the Decisions page's "Check an idea",
// or a coding agent asking before it starts). Nothing is stored. Conflicts come first.
async function checkIdea({ summary, description, projectKey, labels = [], components = [] }, decisions) {
  const issue = { key: 'DRAFT', projectKey, summary: String(summary || ''), description: String(description || ''), labels, components };
  decisions = decisions || (await listDecisions({ status: 'accepted' }));
  const judged = await judgeCandidates(issue, findCandidates(issue, decisions), ask);
  const byId = Object.fromEntries(decisions.map((d) => [d.id, d]));
  return judged
    .filter((r) => r.verdict !== 'unrelated' && byId[r.decisionId])
    .map((r) => {
      const d = byId[r.decisionId];
      return { decisionId: d.id, title: d.title, statement: d.statement, rationale: d.rationale, decidedAt: d.decidedAt, verdict: r.verdict, warning: isWarning(r), explanation: r.explanation, issueQuote: r.issueQuote, judgedBy: r.judgedBy };
    })
    .sort((a, b) => Number(b.warning) - Number(a.warning));
}

// Rovo and MCP calls may run in the app's Confluence installation, whose storage is empty
// (storage is per installation). There they read the copy the Jira installation publishes.
const agentDecisions = (context, opts = {}) => (inJira(context) ? listDecisions(opts) : readSharedDecisions(opts));

const logAction = (name, context) =>
  console.log(`Kassandra action ${name}: ${inJira(context) ? 'jira storage' : 'shared copy'} (${context?.installContext || 'install unknown'})`);

const NEEDS_JIRA = 'Saving decisions only works from Kassandra in Jira (this request reached the app in another product). Open a Jira project → Decisions, or ask the Kassandra agent from Jira.';

export async function actionCheckConflicts(payload, context) {
  logAction('check-conflicts', context);
  const { issueKey, summary, description } = payload;
  let result;
  if (issueKey && inJira(context)) {
    const check = await checkIssue(issueKey);
    result = check.results.map((r) => ({ decision: r.decision.title, verdict: r.verdict, warning: r.warning, explanation: r.explanation, reasoning: r.decision.rationale }));
  } else {
    // Outside Jira nothing is cached: an issue is read and judged like a draft against the shared copy.
    const work = issueKey ? await getIssue(issueKey) : { summary, description, projectKey: payload.projectKey };
    result = (await checkIdea(work, await agentDecisions(context, { status: 'accepted' })))
      .map((r) => ({ decision: r.title, verdict: r.verdict, warning: r.warning, explanation: r.explanation, reasoning: r.rationale }));
  }
  return toText({ conflicts: result.filter((r) => r.warning), related: result.filter((r) => !r.warning) });
}

export async function actionDecisionsForPath({ path }, context) {
  logAction('decisions-for-path', context);
  const hits = decisionsForPath(String(path || ''), await agentDecisions(context, { status: 'accepted' }));
  return toText(hits.map(({ decision: d, reason }) => ({ title: d.title, decision: d.statement, reasoning: d.rationale, why: reason, decidedAt: d.decidedAt })));
}

export async function actionListDecisions({ query, status }, context) {
  logAction('list-decisions', context);
  const all = await agentDecisions(context, status ? { status } : {});
  const q = String(query || '').toLowerCase();
  const hits = q ? all.filter((d) => `${d.title} ${d.statement} ${d.rationale} ${(d.keywords || []).join(' ')}`.toLowerCase().includes(q)) : all;
  return toText(hits.slice(0, 25).map((d) => ({ id: d.id, title: d.title, status: d.status, decision: d.statement, reasoning: d.rationale, decidedAt: d.decidedAt, source: d.source })));
}

export async function actionLogDecision(payload, context) {
  if (!inJira(context)) return toText({ created: null, note: NEEDS_JIRA });
  const d = await saveDecision(
    { title: payload.title, statement: payload.statement, rationale: payload.rationale, keywords: String(payload.keywords || '').split(','), status: 'proposed', source: { type: 'rovo' } },
    context?.principal?.accountId,
  );
  return toText({ created: d.id, status: d.status, note: 'Logged as Proposed. An owner accepts it in Kassandra before it is enforced.' });
}

export async function actionExtractDecisions(payload, context) {
  if (!inJira(context)) return toText({ proposed: [], note: NEEDS_JIRA });
  const { notes, pageUrl } = payload || {};
  const accountId = context?.principal?.accountId;
  const pageId = pageIdFrom(pageUrl);
  const r = pageId
    ? await importConfluencePage(pageId, { actorId: accountId, force: true })
    : { decisions: await importNotes({ text: notes, source: { type: 'rovo' }, owners: accountId ? [accountId] : [] }) };
  return toText({
    proposed: r.decisions.map((d) => ({ id: d.id, title: d.title, decision: d.statement, reasoning: d.rationale, evidence: d.evidence })),
    note: r.decisions.length
      ? 'Saved as Proposed. An owner accepts each one on the Decisions page before it is enforced.'
      : 'No new decisions found in these notes.',
  });
}

// Exported for tests that exercise action wiring without Forge.
export const _internal = { getIssue };
