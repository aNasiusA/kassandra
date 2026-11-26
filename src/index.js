import ResolverModule from '@forge/resolver';
import { checkIssue, openWarnings } from './lib/check.js';
import { listDecisions, getDecision, saveDecision, setStatus, getCheck, saveCheck, deleteDecision } from './lib/store.js';
import { getIssue, addComment, createIssue } from './lib/jira.js';
import { decisionsForPath, findCandidates } from './lib/match.js';
import { judgeCandidates, isWarning } from './lib/judge.js';
import { ask } from './lib/llm.js';
import { SAMPLE_DECISIONS, SAMPLE_ISSUES } from './lib/sample.js';

// ---------- UI resolver (issue panel + admin page) ----------
// @forge/resolver is CommonJS. With "type": "module" the bundler hands us module.exports, not the class.
const Resolver = ResolverModule.default ?? ResolverModule;
const resolver = new Resolver();

resolver.define('getPanel', async ({ payload, context }) => {
  const issueKey = payload.issueKey || context.extension.issue.key;
  const check = (await getCheck(issueKey)) || (await checkIssue(issueKey));
  return { check, warnings: openWarnings(check) };
});

resolver.define('recheck', async ({ payload, context }) => {
  const check = await checkIssue(payload.issueKey || context.extension.issue.key, { force: true });
  return { check, warnings: openWarnings(check) };
});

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
        title: payload.title || `Revisit: ${decision.title}`,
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
      `Kassandra: this issue goes against the decision "${decision.title}". A change to that decision has been proposed.\n\nProposed: ${proposal.statement}\n\nDecision owners ${owners || '(none set)'} can accept or reject it in the Kassandra panel.`,
    );
  } else if (action === 'follow') {
    await addComment(issueKey, `Kassandra: the team will follow the decision "${decision.title}". ${note || ''}`.trim());
  }

  check.resolutions[decisionId] = { action, note: note || '', by: actor, at: new Date().toISOString(), proposalId: proposal?.id || null };
  await saveCheck(issueKey, check);
  return { check, warnings: openWarnings(check), proposal };
});

resolver.define('listDecisions', async ({ payload }) => listDecisions(payload || {}));

resolver.define('saveDecision', async ({ payload, context }) => saveDecision(payload, context.accountId));

resolver.define('deleteDecision', async ({ payload }) => deleteDecision(payload.id));

// Accepting a proposal supersedes the decision it replaces.
resolver.define('setStatus', async ({ payload }) => {
  const d = await setStatus(payload.id, payload.status);
  if (payload.status === 'accepted' && d.supersedes) await setStatus(d.supersedes, 'superseded', { supersededBy: d.id });
  return d;
});

resolver.define('loadSample', async ({ payload, context }) => {
  const existing = await listDecisions();
  const titles = new Set(existing.map((d) => d.title));
  for (const d of SAMPLE_DECISIONS) {
    if (!titles.has(d.title)) await saveDecision({ ...d, status: 'accepted', source: { type: 'sample' } }, context.accountId);
  }
  const created = [];
  if (payload?.projectKey) {
    for (const i of SAMPLE_ISSUES) {
      const issue = await createIssue(payload.projectKey, i.summary, i.description);
      created.push(issue.key);
    }
  }
  return { decisions: SAMPLE_DECISIONS.length, issues: created };
});

export const handler = resolver.getDefinitions();

// ---------- Trigger: issue created / updated ----------
export async function onIssueEvent(event) {
  const key = event.issue?.key;
  if (!key) return;
  const before = await getCheck(key);
  const check = await checkIssue(key);
  // Comment once per newly found conflict, so the warning is seen even outside the panel.
  const seen = new Set((before?.results || []).filter((r) => r.warning).map((r) => r.decisionId));
  const fresh = openWarnings(check).filter((r) => !seen.has(r.decisionId));
  for (const w of fresh) {
    await addComment(
      key,
      `Kassandra: this may go against the team decision "${w.decision.title}" (decided ${w.decision.decidedAt?.slice(0, 10) || 'earlier'}).\n\n${w.explanation}\n\nOpen the Kassandra panel on this issue to follow the decision, propose a change, or dismiss.`,
    );
  }
}

// ---------- Rovo actions (also exposed as MCP tools) ----------
const toText = (o) => JSON.stringify(o, null, 2);

export async function actionCheckConflicts(payload) {
  const { issueKey, summary, description } = payload;
  let result;
  if (issueKey) {
    const check = await checkIssue(issueKey);
    result = check.results.map((r) => ({ decision: r.decision.title, verdict: r.verdict, warning: r.warning, explanation: r.explanation, reasoning: r.decision.rationale }));
  } else {
    // Free-text check: lets a coding agent ask before a ticket even exists.
    const issue = { key: 'DRAFT', projectKey: payload.projectKey, summary: summary || '', description: description || '', labels: [], components: [] };
    const decisions = await listDecisions({ status: 'accepted' });
    const judged = await judgeCandidates(issue, findCandidates(issue, decisions), ask);
    const byId = Object.fromEntries(decisions.map((d) => [d.id, d]));
    result = judged
      .filter((r) => r.verdict !== 'unrelated')
      .map((r) => ({ decision: byId[r.decisionId].title, verdict: r.verdict, warning: isWarning(r), explanation: r.explanation, reasoning: byId[r.decisionId].rationale }));
  }
  return toText({ conflicts: result.filter((r) => r.warning), related: result.filter((r) => !r.warning) });
}

export async function actionDecisionsForPath({ path }) {
  const hits = decisionsForPath(String(path || ''), await listDecisions({ status: 'accepted' }));
  return toText(hits.map(({ decision: d, reason }) => ({ title: d.title, decision: d.statement, reasoning: d.rationale, why: reason, decidedAt: d.decidedAt })));
}

export async function actionListDecisions({ query, status }) {
  const all = await listDecisions(status ? { status } : {});
  const q = String(query || '').toLowerCase();
  const hits = q ? all.filter((d) => `${d.title} ${d.statement} ${d.rationale} ${d.keywords.join(' ')}`.toLowerCase().includes(q)) : all;
  return toText(hits.slice(0, 25).map((d) => ({ id: d.id, title: d.title, status: d.status, decision: d.statement, reasoning: d.rationale, decidedAt: d.decidedAt, source: d.source })));
}

export async function actionLogDecision(payload, context) {
  const d = await saveDecision(
    { title: payload.title, statement: payload.statement, rationale: payload.rationale, keywords: String(payload.keywords || '').split(','), status: 'proposed', source: { type: 'rovo' } },
    context?.principal?.accountId,
  );
  return toText({ created: d.id, status: d.status, note: 'Logged as Proposed. An owner accepts it in Kassandra before it is enforced.' });
}

// Exported for tests that exercise action wiring without Forge.
export const _internal = { getIssue };
