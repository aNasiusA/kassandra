// End-to-end loop with Forge modules mocked: Detect -> Warn -> Resolve -> Supersede.
import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const db = new Map();
const comments = [];
const commentBodies = [];
const issues = new Map();
const created = []; // { as, fields } for every issue the app created
let llmCalls = 0;
const pages = new Map(); // Confluence page id -> { title, text, ownerId }
let extractReply = null; // what the mock model "finds" in meeting notes
let nextIssue = 1;
const props = new Map(); // Jira app properties (the shared copy of the decisions)

// Mentions read back as [~accountid:X] so assertions can stay on plain text.
const adfText = (doc) => doc.content.map((c) => c.content.map((n) => (n.type === 'mention' ? `[~accountid:${n.attrs.id}]` : n.text)).join('')).join('\n\n');
const route = (s, ...v) => s.reduce((a, x, i) => a + x + (v[i] ?? ''), '');

const ISSUE_TYPES = [
  { id: '10000', name: 'Epic', subtask: false },
  { id: '10001', name: 'Sub-task', subtask: true },
  { id: '10002', name: 'Task', subtask: false },
];

// Reads and comments go through asApp; creating issues must go through asUser (see jira.js).
// Each client only answers the calls it is expected to make, so using the wrong one fails loudly.
const asApp = () => ({
  requestConfluence: async (path) => {
    if (String(path).includes('/rest/api/search')) {
      const results = [...pages].reverse().map(([id, p]) => ({ content: { id, type: 'page', title: p.title }, lastModified: p.lastModified ?? new Date().toISOString() }));
      return { ok: true, json: async () => ({ results }) };
    }
    const id = String(path).match(/pages\/(\d+)/)?.[1];
    const p = pages.get(id);
    if (!p) return { ok: false, status: 404, json: async () => ({}) };
    const adf = { type: 'doc', content: p.text.split('\n\n').map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) };
    return { ok: true, json: async () => ({ id, title: p.title, ownerId: p.ownerId, body: { atlas_doc_format: { value: JSON.stringify(adf) } }, _links: { base: 'https://x.atlassian.net/wiki', webui: `/spaces/ENG/pages/${id}` } }) };
  },
  requestJira: async (path, opts = {}) => {
    const p = String(path);
    const prop = p.match(/^\/rest\/forge\/1\/app\/properties\/(.+)$/)?.[1];
    if (prop && opts.method === 'PUT') { props.set(prop, JSON.parse(opts.body)); return { ok: true, status: 200, json: async () => ({}) }; }
    if (prop) return props.has(prop) ? { ok: true, status: 200, json: async () => ({ key: prop, value: JSON.stringify(props.get(prop)) }) } : { ok: false, status: 404, json: async () => ({}) };
    if (p.includes('/comment')) { commentBodies.push(JSON.parse(opts.body)); comments.push(adfText(JSON.parse(opts.body).body)); return { ok: true, json: async () => ({}) }; }
    const key = p.match(/issue\/([A-Z]+-\d+)/)?.[1];
    const i = key && issues.get(key);
    if (!i) throw new Error(`asApp mock: unexpected request ${opts.method || 'GET'} ${p}`);
    return { ok: true, json: async () => ({ id: '1', key, fields: { summary: i.summary, description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: i.description }] }] }, labels: [], components: [], project: { key: 'DEMO' } } }) };
  },
});
const asUser = () => ({
  requestJira: async (path, opts = {}) => {
    const p = String(path);
    if (/\/project\/[A-Z]+$/.test(p) && !opts.method) return { ok: true, json: async () => ({ issueTypes: ISSUE_TYPES }) };
    if (p.endsWith('/rest/api/3/issue') && opts.method === 'POST') {
      const { fields } = JSON.parse(opts.body);
      const key = `${fields.project.key}-${nextIssue++}`;
      created.push({ as: 'user', fields });
      issues.set(key, { summary: fields.summary, description: adfText(fields.description) });
      return { ok: true, json: async () => ({ id: String(nextIssue), key }) };
    }
    throw new Error(`asUser mock: unexpected request ${opts.method || 'GET'} ${p}`);
  },
});

// namedExports/defaultExport: the `exports` option needs a newer Node than the Forge CLI supports (22.x).
mock.module('@forge/kvs', { namedExports: {
  kvs: {
    get: async (k) => db.get(k),
    set: async (k, v) => { db.set(k, structuredClone(v)); },
    delete: async (k) => { db.delete(k); },
    query: () => { const q = { p: '', where(_, c) { q.p = c.v; return q; }, limit() { return q; }, cursor() { return q; },
      getMany: async () => ({ results: [...db].filter(([k]) => k.startsWith(q.p)).map(([key, value]) => ({ key, value })) }) }; return q; },
  },
  WhereConditions: { beginsWith: (v) => ({ v }) },
}});
mock.module('@forge/api', { defaultExport: { asApp, asUser }, namedExports: { route } });
mock.module('@forge/llm', { namedExports: {
  list: async () => ({ models: [{ model: 'sonnet-x', status: 'active', class: 'sonnet' }, { model: 'haiku-x', status: 'active', class: 'haiku' }] }),
  chat: async (req) => {
    llmCalls++;
    assert.equal(req.model, 'haiku-x');
    const u = req.messages[1].content[0].text;
    if (/meeting notes/.test(req.messages[0].content[0].text)) {
      assert.equal(req.max_completion_tokens, 1500);
      return { choices: [{ message: { content: JSON.stringify(extractReply ?? { decisions: [] }) } }] };
    }
    // Conflict when the decision itself mandates Aegis ID and the work moves to Hermes.
    const decision = u.match(/^Decision: (.*)$/m)[1];
    const conflict = /Aegis ID/.test(decision) && /Hermes/.test(u.split('PLANNED WORK')[1]);
    return { choices: [{ message: { content: [{ type: 'text', text: JSON.stringify({ verdict: conflict ? 'conflict' : 'unrelated', confidence: conflict ? 0.92 : 0.1, explanation: conflict ? 'Moving login to Hermes reverses the Aegis ID decision.' : '', issueQuote: conflict ? 'onto Hermes Auth' : '' }) }] } }] };
  },
}});
mock.module('@forge/resolver', { defaultExport: class { constructor() { this.d = {}; } define(n, f) { this.d[n] = f; } getDefinitions() { return this.d; } } });

const app = await import('../src/index.js');
const { SAMPLE_DECISIONS, SAMPLE_ISSUES } = await import('../src/lib/sample.js');
const call = (n, payload, accountId = 'u-alice') => app.handler[n]({ payload, context: { accountId, extension: {} } });
const aegis = async () => (await call('listDecisions', {})).find((d) => d.title === 'Use Aegis ID for all customer login');

beforeEach(() => {
  db.clear();
  issues.clear();
  comments.length = 0;
  commentBodies.length = 0;
  created.length = 0;
  nextIssue = 1;
  props.clear();
  pages.clear();
  extractReply = null;
});

test('loadSample saves the sample decisions as accepted, owned by the caller', async () => {
  const r = await call('loadSample', {});
  assert.deepEqual(r, { decisions: SAMPLE_DECISIONS.length, added: SAMPLE_DECISIONS.length, issues: [] });
  const all = await call('listDecisions', {});
  assert.equal(all.length, SAMPLE_DECISIONS.length);
  for (const d of all) {
    assert.equal(d.status, 'accepted');
    assert.deepEqual(d.owners, ['u-alice']);
    assert.deepEqual(d.source, { type: 'sample' });
  }
  assert.equal(created.length, 0, 'no project key, no issues');
});

test('loadSample creates the sample issues as the user, using a non-subtask Task type', async () => {
  const r = await call('loadSample', { projectKey: 'DEMO' });
  assert.deepEqual(r.issues, ['DEMO-1', 'DEMO-2', 'DEMO-3']);
  assert.equal(created.length, SAMPLE_ISSUES.length);
  created.forEach((c, i) => {
    assert.equal(c.as, 'user');
    assert.equal(c.fields.issuetype.id, '10002');
    assert.equal(c.fields.summary, SAMPLE_ISSUES[i].summary);
    assert.equal(adfText(c.fields.description), SAMPLE_ISSUES[i].description);
  });
  // The trigger ignores the app's own issues, so loadSample comments on the conflict itself.
  assert.equal(comments.length, 1, 'one warning comment, on the Hermes issue only');
  assert.match(comments[0], /Use Aegis ID for all customer login/);
});

test('loadSample does not duplicate decisions when run twice', async () => {
  await call('loadSample', {});
  await call('loadSample', {}, 'u-bob');
  const all = await call('listDecisions', {});
  assert.equal(all.length, SAMPLE_DECISIONS.length);
  assert.ok(all.every((d) => d.owners[0] === 'u-alice'), 'existing decisions keep their owner');
});

test('full loop', async () => {
  await call('loadSample', { projectKey: 'DEMO' });
  const accepted = await call('listDecisions', { status: 'accepted' });
  assert.equal(accepted.length, 5);

  await app.onIssueEvent({ issue: { key: 'DEMO-1' } });
  assert.equal(comments.length, 1, 'one warning comment');
  assert.match(comments[0], /Use Aegis ID for all customer login/);

  // Re-firing with unchanged content does not re-judge or re-comment.
  const calls = llmCalls;
  await app.onIssueEvent({ issue: { key: 'DEMO-1' } });
  assert.equal(llmCalls, calls);
  assert.equal(comments.length, 1);

  const panel = await call('getPanel', { issueKey: 'DEMO-1' });
  assert.equal(llmCalls, calls, 'panel reuses the saved check');
  assert.equal(panel.warnings.length, 1);
  const w = panel.warnings[0];

  const r = await call('resolve', { issueKey: 'DEMO-1', decisionId: w.decisionId, action: 'propose', statement: 'Customer login moves to Hermes Auth', note: 'Acme contract ended' }, 'u-bob');
  assert.equal(r.warnings.length, 0, 'resolved warning is gone');
  assert.equal(r.proposal.status, 'proposed');
  assert.match(comments.at(-1), /\[~accountid:u-alice\]/, 'owner is mentioned');

  await call('setStatus', { id: r.proposal.id, status: 'accepted' });
  const old = (await call('listDecisions', {})).find((d) => d.id === w.decisionId);
  assert.equal(old.status, 'superseded');
  assert.equal(old.supersededBy, r.proposal.id);
});

test('unrelated issue stays quiet', async () => {
  await call('loadSample', {});
  issues.set('DEMO-3', SAMPLE_ISSUES[2]);
  await app.onIssueEvent({ issue: { key: 'DEMO-3' } });
  assert.equal(comments.length, 0);
});

test('the panel tracks a proposed change through pending, accepted and rejected', async () => {
  await call('loadSample', {});
  issues.set('DEMO-1', SAMPLE_ISSUES[0]);
  const oldId = (await call('getPanel', { issueKey: 'DEMO-1' })).warnings[0].decisionId;

  const r = await call('resolve', { issueKey: 'DEMO-1', decisionId: oldId, action: 'propose', statement: 'Customer login moves to Hermes Auth' }, 'u-bob');
  assert.equal(r.warnings.length, 0, 'not a live warning while the proposal waits');
  assert.deepEqual(r.proposals.map((p) => [p.decisionId, p.status, p.statement]), [[oldId, 'proposed', 'Customer login moves to Hermes Auth']]);
  assert.equal(r.proposals[0].decisionTitle, 'Use Aegis ID for all customer login');
  assert.equal(r.proposal.title, 'Customer login moves to Hermes Auth', 'named after what it proposes, not "Revisit: ..."');

  await call('setStatus', { id: r.proposal.id, status: 'accepted' });
  const accepted = await call('getPanel', { issueKey: 'DEMO-1' });
  assert.equal(accepted.proposals[0].status, 'accepted');
  assert.equal(accepted.warnings.length, 0);
});

test('a rejected proposal reopens the warning, since the decision still stands', async () => {
  await call('loadSample', {});
  issues.set('DEMO-1', SAMPLE_ISSUES[0]);
  const oldId = (await call('getPanel', { issueKey: 'DEMO-1' })).warnings[0].decisionId;
  const r = await call('resolve', { issueKey: 'DEMO-1', decisionId: oldId, action: 'propose', statement: 'Move to Hermes' }, 'u-bob');

  await call('setStatus', { id: r.proposal.id, status: 'rejected' });
  const after = await call('getPanel', { issueKey: 'DEMO-1' });
  assert.equal(after.proposals[0].status, 'rejected');
  assert.deepEqual(after.warnings.map((w) => w.decisionId), [oldId]);
});

test('superseding a decision refreshes the panel of an issue checked before', async () => {
  await call('loadSample', {});
  issues.set('DEMO-1', SAMPLE_ISSUES[0]);
  const before = await call('getPanel', { issueKey: 'DEMO-1' });
  assert.equal(before.warnings.length, 1);
  const oldId = before.warnings[0].decisionId;

  const { proposal } = await call('resolve', { issueKey: 'DEMO-1', decisionId: oldId, action: 'propose', statement: 'Customer login moves to Hermes Auth' }, 'u-bob');
  await call('setStatus', { id: proposal.id, status: 'accepted' });

  const calls = llmCalls;
  const after = await call('getPanel', { issueKey: 'DEMO-1' });
  assert.ok(llmCalls > calls, 're-judged against the new decision set');
  assert.ok(!after.check.results.some((x) => x.decisionId === oldId), 'superseded decision no longer reported');
  assert.equal(after.warnings.length, 0);
  assert.equal(after.check.resolutions[oldId].action, 'propose', 'resolutions survive the re-check');

  // Nothing changed since: no further LLM calls.
  const settled = llmCalls;
  await call('getPanel', { issueKey: 'DEMO-1' });
  await app.onIssueEvent({ issue: { key: 'DEMO-1' } });
  assert.equal(llmCalls, settled);
});

test('a newly accepted decision warns on an existing issue, via the trigger and the panel', async () => {
  issues.set('DEMO-7', SAMPLE_ISSUES[0]);
  await app.onIssueEvent({ issue: { key: 'DEMO-7' } });
  assert.equal(comments.length, 0, 'no decisions yet');

  await call('saveDecision', { ...SAMPLE_DECISIONS[0], status: 'accepted' });

  // The next issue event re-checks even though the issue content is unchanged, and comments once.
  await app.onIssueEvent({ issue: { key: 'DEMO-7' } });
  assert.equal(comments.length, 1);
  assert.match(comments[0], /Use Aegis ID for all customer login/);

  const calls = llmCalls;
  const panel = await call('getPanel', { issueKey: 'DEMO-7' });
  assert.equal(panel.warnings.length, 1);
  assert.equal(panel.check.decisionsConsidered, 1);
  assert.equal(llmCalls, calls, 'panel reuses the fresh check');

  // Panel path: a decision added while nobody touches the issue still shows up on open.
  issues.set('DEMO-8', SAMPLE_ISSUES[0]);
  await call('deleteDecision', { id: panel.warnings[0].decisionId });
  assert.equal((await call('getPanel', { issueKey: 'DEMO-8' })).warnings.length, 0);
  await call('saveDecision', { ...SAMPLE_DECISIONS[0], status: 'accepted' });
  assert.equal((await call('getPanel', { issueKey: 'DEMO-8' })).warnings.length, 1);
});

test('only owners of the superseded decision can accept or reject a proposal', async () => {
  await call('loadSample', {});
  issues.set('DEMO-1', SAMPLE_ISSUES[0]);
  const { warnings } = await call('getPanel', { issueKey: 'DEMO-1' });
  const { proposal } = await call('resolve', { issueKey: 'DEMO-1', decisionId: warnings[0].decisionId, action: 'propose', statement: 'Move to Hermes' }, 'u-bob');

  // The proposer owns the proposal, but not the decision it replaces.
  assert.deepEqual(proposal.owners, ['u-bob']);
  for (const status of ['accepted', 'rejected']) {
    await assert.rejects(call('setStatus', { id: proposal.id, status }, 'u-bob'), /Only the owners of "Use Aegis ID for all customer login"/);
    await assert.rejects(call('setStatus', { id: proposal.id, status }, 'u-mallory'), /Only the owners/);
  }
  // No signed-in user (e.g. an anonymous context) is never an owner.
  await assert.rejects(app.handler.setStatus({ payload: { id: proposal.id, status: 'accepted' }, context: {} }), /Only the owners/);
  assert.equal((await aegis()).status, 'accepted', 'nothing changed');

  const r = await call('setStatus', { id: proposal.id, status: 'rejected' }, 'u-alice');
  assert.equal(r.status, 'rejected');
  assert.equal((await aegis()).status, 'accepted', 'rejecting leaves the old decision in force');

  await assert.rejects(call('setStatus', { id: proposal.id, status: 'accepted' }, 'u-alice'), /already rejected/);
});

test('a proposal that supersedes nothing is decided by its own owners', async () => {
  const p = await call('saveDecision', { title: 'Adopt Kafka', statement: 'Events go through Kafka.', status: 'proposed' }, 'u-carol');
  await assert.rejects(call('setStatus', { id: p.id, status: 'accepted' }, 'u-alice'), /Only the owners of "Adopt Kafka" can accept it/);
  const d = await call('setStatus', { id: p.id, status: 'accepted' }, 'u-carol');
  assert.equal(d.status, 'accepted');
});

test('setStatus only accepts or rejects proposals', async () => {
  await call('loadSample', {});
  const d = await aegis();
  await assert.rejects(call('setStatus', { id: d.id, status: 'superseded' }), /only be accepted or rejected/);
  await assert.rejects(call('setStatus', { id: d.id, status: 'rejected' }), /already accepted/);
  await assert.rejects(call('setStatus', { id: 'nope', status: 'accepted' }), /no longer exists/);
});

// ---------- Editing and deleting decisions ----------
const hermesPanel = async (key = 'DEMO-1') => {
  await call('loadSample', {});
  issues.set(key, SAMPLE_ISSUES[0]);
  const panel = await call('getPanel', { issueKey: key });
  assert.equal(panel.warnings.length, 1);
  return panel;
};

test('editing an accepted decision re-runs existing checks', async () => {
  const before = await hermesPanel();
  const d = await aegis();

  // The owner rewrites the decision so the issue no longer goes against it.
  const edited = await call('saveDecision', { id: d.id, statement: 'Customer login uses a certified identity provider.' });
  assert.equal(edited.status, 'accepted');
  assert.equal(edited.decidedAt, d.decidedAt, 'an edit keeps the decision date');
  assert.deepEqual(edited.keywords, d.keywords, 'fields left out of the edit are kept');

  const calls = llmCalls;
  const after = await call('getPanel', { issueKey: 'DEMO-1' });
  assert.ok(llmCalls > calls, 're-judged against the edited decision');
  assert.notEqual(after.check.decisionsVersion, before.check.decisionsVersion);
  assert.equal(after.warnings.length, 0);

  // Saving the same content again changes nothing that matters: no re-judge.
  await call('saveDecision', { id: d.id, statement: edited.statement, title: edited.title });
  const settled = llmCalls;
  await call('getPanel', { issueKey: 'DEMO-1' });
  await app.onIssueEvent({ issue: { key: 'DEMO-1' } });
  assert.equal(llmCalls, settled);
});

test('deleting an accepted decision re-runs existing checks', async () => {
  const before = await hermesPanel();
  const id = before.warnings[0].decisionId;

  assert.deepEqual(await call('deleteDecision', { id }), { deleted: id });
  const after = await call('getPanel', { issueKey: 'DEMO-1' });
  assert.equal(after.warnings.length, 0);
  assert.ok(!after.check.results.some((r) => r.decisionId === id), 'deleted decision is no longer reported');
  assert.equal(after.check.decisionsConsidered, SAMPLE_DECISIONS.length - 1);
  assert.notEqual(after.check.decisionsVersion, before.check.decisionsVersion);

  await assert.rejects(call('deleteDecision', { id }), /no longer exists/);
});

test('a dismissed warning stays dismissed after decisions change', async () => {
  const before = await hermesPanel();
  const id = before.warnings[0].decisionId;
  await app.onIssueEvent({ issue: { key: 'DEMO-1' } });
  const dismissed = await call('resolve', { issueKey: 'DEMO-1', decisionId: id, action: 'dismiss' }, 'u-bob');
  assert.equal(dismissed.warnings.length, 0);
  const commentsBefore = comments.length;

  // Each change to the accepted set forces a re-check; the conflict is found again but stays resolved.
  const changes = [
    () => call('saveDecision', { title: 'Tabs, not spaces', statement: 'Indent with tabs.', keywords: ['tabs'], status: 'accepted' }, 'u-carol'),
    async () => call('saveDecision', { id, rationale: 'Contract renewed with Acme Bank.' }),
    async () => call('deleteDecision', { id: (await call('listDecisions', {})).find((d) => /Obol Pay/.test(d.title)).id }),
  ];
  for (const change of changes) {
    await change();
    const calls = llmCalls;
    const panel = await call('getPanel', { issueKey: 'DEMO-1' });
    assert.ok(llmCalls > calls, 're-checked');
    assert.ok(panel.check.results.some((r) => r.decisionId === id && r.warning), 'still a conflict');
    assert.equal(panel.warnings.length, 0, 'but not shown as open');
    assert.equal(panel.check.resolutions[id].action, 'dismiss');
    assert.equal(panel.check.resolutions[id].by, 'u-bob');
  }

  // The trigger does not nag about it again either.
  await call('saveDecision', { title: 'Trunk-based development', statement: 'No long-lived branches.', keywords: ['branch'], status: 'accepted' });
  await app.onIssueEvent({ issue: { key: 'DEMO-1' } });
  assert.equal(comments.length, commentsBefore);
});

test('a non-owner cannot edit or delete a decision', async () => {
  await call('loadSample', {});
  const d = await aegis();

  await assert.rejects(call('saveDecision', { id: d.id, statement: 'Use anything.' }, 'u-mallory'), /Only the owners of "Use Aegis ID for all customer login" can edit it/);
  await assert.rejects(call('deleteDecision', { id: d.id }, 'u-mallory'), /Only the owners of "Use Aegis ID for all customer login" can delete it/);
  // No signed-in user is never an owner.
  await assert.rejects(app.handler.saveDecision({ payload: { id: d.id, title: 'x' }, context: {} }), /Only the owners/);
  await assert.rejects(app.handler.deleteDecision({ payload: { id: d.id }, context: {} }), /Only the owners/);
  assert.deepEqual(await aegis(), d, 'untouched');

  await assert.rejects(call('saveDecision', { id: 'nope', title: 'x', statement: 'y' }), /no longer exists/);
  assert.equal((await call('listDecisions', {})).length, SAMPLE_DECISIONS.length, 'an unknown id does not create a decision');
});

test('an edit cannot change status, owners or what a proposal supersedes', async () => {
  const { warnings } = await hermesPanel();
  const { proposal } = await call('resolve', { issueKey: 'DEMO-1', decisionId: warnings[0].decisionId, action: 'propose', statement: 'Move to Hermes' }, 'u-bob');

  // Bob owns his proposal, so he may reword it, but not accept it or cut the old decision's owners out.
  const r = await call('saveDecision', { id: proposal.id, statement: 'Move login to Hermes Auth', status: 'accepted', owners: ['u-mallory'], supersedes: null, decidedAt: '2020-01-01T00:00:00.000Z' }, 'u-bob');
  assert.equal(r.statement, 'Move login to Hermes Auth');
  assert.equal(r.status, 'proposed');
  assert.deepEqual(r.owners, ['u-bob']);
  assert.equal(r.supersedes, warnings[0].decisionId);
  assert.equal(r.decidedAt, null);
  assert.equal(r.createdBy, 'u-bob');
  await assert.rejects(call('setStatus', { id: proposal.id, status: 'accepted' }, 'u-bob'), /Only the owners/);
  assert.equal((await aegis()).status, 'accepted');
});

test('scope from the form (comma separated) makes decisions-for-path work', async () => {
  const d = await call('saveDecision', {
    title: 'Invoices are immutable', statement: 'Never update an issued invoice; issue a credit note.', status: 'accepted',
    keywords: 'Invoice, credit ,', scope: { paths: 'services/billing/**, db/migrations/ ,', labels: 'finance', components: '' },
  });
  assert.deepEqual(d.keywords, ['invoice', 'credit']);
  assert.deepEqual(d.scope, { projects: [], components: [], labels: ['finance'], paths: ['services/billing/**', 'db/migrations/'] });

  const hits = JSON.parse(await app.actionDecisionsForPath({ path: 'services/billing/ledger/post.ts' }));
  assert.deepEqual(hits.map((h) => [h.title, h.why]), [['Invoices are immutable', 'path services/billing/**']]);
  assert.deepEqual(JSON.parse(await app.actionDecisionsForPath({ path: 'web/app.tsx' })), []);

  // Editing one scope field leaves the others alone; clearing a field removes it.
  const e = await call('saveDecision', { id: d.id, scope: { paths: 'web/**' } });
  assert.deepEqual(e.scope, { projects: [], components: [], labels: ['finance'], paths: ['web/**'] });
  assert.equal(JSON.parse(await app.actionDecisionsForPath({ path: 'web/app.tsx' })).length, 1);
  const cleared = await call('saveDecision', { id: d.id, scope: { paths: '', labels: '' } });
  assert.deepEqual(cleared.scope, { projects: [], components: [], labels: [], paths: [] });
});

test('MCP/Rovo actions return useful text', async () => {
  await call('loadSample', {});
  const out = JSON.parse(await app.actionDecisionsForPath({ path: 'src/api/graphql/schema.ts' }));
  assert.ok(out.some((d) => /REST/.test(d.title)));
  const list = JSON.parse(await app.actionListDecisions({ query: 'obol' }));
  assert.equal(list[0].title, 'Obol Pay is our only payment provider');
  const draft = JSON.parse(await app.actionCheckConflicts({ summary: 'Add Coinpurse checkout' }));
  assert.ok(Array.isArray(draft.conflicts));
});

// ---------- Meeting notes -> Proposed decisions ----------
const KAFKA = { title: 'Kafka for all service events', statement: 'Services publish domain events to Kafka, not to direct HTTP callbacks.', rationale: 'Replay and fan-out.', keywords: ['kafka', 'events', 'queue'], quote: 'agreed: events go through Kafka', confidence: 0.9 };

test('pasted notes become Proposed decisions owned by the caller, who can accept them', async () => {
  extractReply = { decisions: [KAFKA, { ...KAFKA, title: 'Maybe try Rust', statement: 'Look into Rust.', confidence: 0.3 }] };
  const r = await call('importNotes', { input: 'Arch sync. After a long debate we agreed: events go through Kafka. Someone might try Rust.' }, 'u-bob');
  assert.equal(r.decisions.length, 1, 'low-confidence guesses are dropped');
  const d = r.decisions[0];
  assert.deepEqual([d.title, d.status, d.owners, d.source, d.evidence], [KAFKA.title, 'proposed', ['u-bob'], { type: 'notes' }, KAFKA.quote]);
  assert.equal((await call('setStatus', { id: d.id, status: 'accepted' }, 'u-bob')).status, 'accepted');
});

test('notes do not re-propose decisions the team already has', async () => {
  await call('loadSample', {});
  extractReply = { decisions: [{ ...KAFKA, title: 'Use Aegis ID for all customer login!' }, KAFKA] };
  const r = await call('importNotes', { input: 'we decided again on Aegis ID, and agreed on Kafka' });
  assert.deepEqual(r.decisions.map((d) => d.title), [KAFKA.title]);
});

test('a Confluence page link is read, and its decisions link back to the page', async () => {
  pages.set('4242', { title: 'Architecture sync 2026-12-01', text: 'Attendees: A, B\n\nDecided: events go through Kafka.', ownerId: 'u-carol' });
  extractReply = { decisions: [KAFKA] };
  const r = await call('importNotes', { input: 'https://x.atlassian.net/wiki/spaces/ENG/pages/4242/Architecture+sync' }, 'u-bob');
  assert.equal(r.from, 'Architecture sync 2026-12-01');
  assert.deepEqual(r.decisions[0].source, { type: 'confluence', ref: '4242', title: 'Architecture sync 2026-12-01', url: 'https://x.atlassian.net/wiki/spaces/ENG/pages/4242' });
  assert.deepEqual(r.decisions[0].owners, ['u-bob'], 'whoever imports by hand reviews it');
});

const JIRA = { installContext: 'ari:cloud:jira::site/abc' };

test('the notes scan proposes decisions from recent meeting notes once, owned by the page owner', async () => {
  pages.set('7', { title: 'Weekly planning notes', text: 'We agreed that events go through Kafka.', ownerId: 'u-carol' });
  extractReply = { decisions: [KAFKA] };
  await app.onNotesScan({}, JIRA);
  const all = await call('listDecisions', {});
  assert.deepEqual(all.map((d) => [d.title, d.status, d.owners[0], d.source.type]), [[KAFKA.title, 'proposed', 'u-carol', 'confluence']]);

  const before = llmCalls;
  await app.onNotesScan({}, JIRA);
  assert.equal(llmCalls, before, 'an unchanged page is not read again');

  // Only the page owner decides; someone else cannot accept it.
  await assert.rejects(call('setStatus', { id: all[0].id, status: 'accepted' }, 'u-bob'), /Only the owners/);
  assert.equal((await call('setStatus', { id: all[0].id, status: 'accepted' }, 'u-carol')).status, 'accepted');
});

test('the notes scan reads an edited page again and proposes only what is new', async () => {
  pages.set('7', { title: 'Weekly planning notes', text: 'We agreed that events go through Kafka.', ownerId: 'u-carol' });
  extractReply = { decisions: [KAFKA] };
  await app.onNotesScan({}, JIRA);
  pages.set('7', { ...pages.get('7'), text: 'We agreed that events go through Kafka. We also decided to use Terraform.' });
  extractReply = { decisions: [KAFKA, { ...KAFKA, title: 'Terraform for infrastructure', statement: 'Infra is managed with Terraform.' }] };
  await app.onNotesScan({}, JIRA);
  assert.deepEqual((await call('listDecisions', {})).map((d) => d.title).sort(), [KAFKA.title, 'Terraform for infrastructure']);
});

test('the notes scan ignores old pages and pages that are not meeting notes', async () => {
  pages.set('8', { title: 'Onboarding guide', text: 'We agreed to use Kafka.', ownerId: 'u-carol' });
  pages.set('9', { title: 'Standup notes', text: 'Nothing new. Blocked on review.', ownerId: 'u-carol' });
  pages.set('10', { title: 'Retro notes', text: 'We agreed to use Kafka.', ownerId: 'u-carol', lastModified: new Date(Date.now() - 2 * 3600e3).toISOString() });
  extractReply = { decisions: [KAFKA] };
  const before = llmCalls;
  await app.onNotesScan({}, JIRA);
  assert.equal(llmCalls, before);
  assert.deepEqual(await call('listDecisions', {}), []);
});

test('the notes scan does nothing in the Confluence installation, whose storage Jira cannot see', async () => {
  pages.set('7', { title: 'Weekly planning notes', text: 'We agreed that events go through Kafka.', ownerId: 'u-carol' });
  extractReply = { decisions: [KAFKA] };
  await app.onNotesScan({}, { installContext: 'ari:cloud:confluence::site/abc' });
  assert.deepEqual(await call('listDecisions', {}), []);
});

test('the Rovo extract action reports what it proposed', async () => {
  extractReply = { decisions: [KAFKA] };
  const out = JSON.parse(await app.actionExtractDecisions({ notes: 'agreed: events go through Kafka' }, { principal: { accountId: 'u-dan' } }));
  assert.equal(out.proposed[0].title, KAFKA.title);
  assert.match(out.note, /Proposed/);
  extractReply = { decisions: [] };
  assert.match(JSON.parse(await app.actionExtractDecisions({ notes: 'just a chat' }, {})).note, /No new decisions/);
});

test('warning comments are internal notes, with no "Kassandra:" prefix and real owner mentions', async () => {
  await call('loadSample', { projectKey: 'DEMO' });
  const warning = commentBodies[0];
  assert.deepEqual(warning.properties, [{ key: 'sd.public.comment', value: { internal: true } }], 'internal in service spaces');
  assert.match(comments[0], /^This may go against the team decision "Use Aegis ID/);
  const { warnings } = await call('getPanel', { issueKey: 'DEMO-1' });
  await call('resolve', { issueKey: 'DEMO-1', decisionId: warnings[0].decisionId, action: 'propose', statement: 'Move to Hermes' }, 'u-bob');
  const mention = commentBodies.at(-1).body.content.flatMap((p) => p.content).find((n) => n.type === 'mention');
  assert.deepEqual(mention, { type: 'mention', attrs: { id: 'u-alice' } }, 'the owner is an ADF mention, not raw text');
});

test('checkIdea checks free text without a ticket and stores nothing', async () => {
  await call('loadSample', {});
  const before = db.size;
  const r = await call('checkIdea', { text: 'Migrate login to Hermes\nMove customer login off our current provider and onto Hermes Auth.' });
  assert.equal(r[0].title, 'Use Aegis ID for all customer login');
  assert.equal(r[0].warning, true);
  assert.ok(r[0].rationale, 'carries the team reasoning');
  assert.equal(db.size, before, 'nothing saved');
  assert.deepEqual(await call('checkIdea', { text: 'Update password reset email copy' }), []);
  await assert.rejects(call('checkIdea', { text: '  ' }), /Describe the planned work/);
});

// Rovo MCP runs the actions in the app's Confluence installation, whose storage is separate.
const CONFLUENCE = { installContext: 'ari:cloud:confluence::site/s1', principal: { accountId: 'u-eve' } };

test('agent actions outside Jira read the copy the Jira side publishes', async () => {
  await call('loadSample', { projectKey: 'DEMO' });
  const jiraDecisions = await call('listDecisions', {});
  // The Confluence installation's storage is empty: only the published copy can answer.
  const saved = new Map(db);
  db.clear();
  const list = JSON.parse(await app.actionListDecisions({ query: 'obol' }, CONFLUENCE));
  assert.equal(list[0].title, 'Obol Pay is our only payment provider');
  assert.equal(JSON.parse(await app.actionListDecisions({}, CONFLUENCE)).length, jiraDecisions.length);
  const path = JSON.parse(await app.actionDecisionsForPath({ path: 'src/payments/checkout.ts' }, CONFLUENCE));
  assert.ok(path.some((d) => d.title === 'Obol Pay is our only payment provider'), 'payments path finds the payment decision');
  const byKey = JSON.parse(await app.actionCheckConflicts({ issueKey: 'DEMO-1' }, CONFLUENCE));
  assert.equal(byKey.conflicts[0].decision, 'Use Aegis ID for all customer login');
  const draft = JSON.parse(await app.actionCheckConflicts({ summary: 'Migrate login to Hermes', description: 'Move customer login onto Hermes Auth.' }, CONFLUENCE));
  assert.equal(draft.conflicts.length, 1);
  assert.equal(db.size, 0, 'nothing written to the Confluence installation');
  for (const [k, v] of saved) db.set(k, v);
});

test('the shared copy follows every change on the Jira side', async () => {
  await call('loadSample', {});
  const shared = () => props.get('kassandra-decisions').decisions;
  assert.equal(shared().length, SAMPLE_DECISIONS.length);
  const d = await aegis();
  await call('saveDecision', { id: d.id, rationale: 'Edited reasoning.' });
  assert.equal(shared().find((x) => x.id === d.id).rationale, 'Edited reasoning.');
  await call('deleteDecision', { id: d.id });
  assert.equal(shared().length, SAMPLE_DECISIONS.length - 1);
  assert.equal(JSON.parse(await app.actionListDecisions({ query: 'aegis' }, CONFLUENCE)).length, 0);
});

test('agent actions outside Jira do not save decisions', async () => {
  extractReply = { decisions: [{ title: 'Events go through the bus', statement: 'x', rationale: 'y', keywords: [], confidence: 0.9, quote: 'q' }] };
  const logged = JSON.parse(await app.actionLogDecision({ title: 'T', statement: 'S' }, CONFLUENCE));
  assert.equal(logged.created, null);
  assert.match(logged.note, /only works from Kassandra in Jira/);
  const extracted = JSON.parse(await app.actionExtractDecisions({ notes: 'agreed: bus' }, CONFLUENCE));
  assert.deepEqual(extracted.proposed, []);
  assert.equal(db.size, 0);
});

test('the shared copy stays under the app property limit', async () => {
  const { snapshot } = await import('../src/lib/shared.js');
  const big = Array.from({ length: 200 }, (_, i) => ({ id: `d${i}`, title: `Decision ${i}`, statement: 's'.repeat(150), rationale: 'r'.repeat(300), keywords: ['k'], status: i < 20 ? 'accepted' : 'proposed' }));
  const snap = snapshot(big);
  assert.ok(JSON.stringify(snap).length < 32768);
  assert.equal(snap.decisions.filter((d) => d.status === 'accepted').length, 20, 'accepted decisions are always kept');
  assert.ok(snap.decisions.filter((d) => d.status === 'accepted').every((d) => d.rationale), 'accepted keep their reasoning');
});
