// End-to-end loop with Forge modules mocked: Detect -> Warn -> Resolve -> Supersede.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const db = new Map();
const comments = [];
const issues = new Map();
let llmCalls = 0;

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
mock.module('@forge/api', { defaultExport: { asApp: () => ({ requestJira: async (path, opts = {}) => {
  const p = String(path);
  if (p.includes('/comment')) { comments.push(JSON.parse(opts.body).body.content.map((c) => c.content[0].text).join('\n\n')); return { ok: true, json: async () => ({}) }; }
  const key = p.match(/issue\/([A-Z]+-\d+)/)[1];
  const i = issues.get(key);
  return { ok: true, json: async () => ({ id: '1', key, fields: { summary: i.summary, description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: i.description }] }] }, labels: [], components: [], project: { key: 'DEMO' } } }) };
} }) }, namedExports: { route: (s, ...v) => s.reduce((a, x, i) => a + x + (v[i] ?? ''), '') } });
mock.module('@forge/llm', { namedExports: {
  list: async () => ({ models: [{ model: 'sonnet-x', status: 'active', class: 'sonnet' }, { model: 'haiku-x', status: 'active', class: 'haiku' }] }),
  chat: async (req) => {
    llmCalls++;
    assert.equal(req.model, 'haiku-x');
    const u = req.messages[1].content[0].text;
    const conflict = /Auth0/.test(u) && /Firebase/.test(u);
    return { choices: [{ message: { content: [{ type: 'text', text: JSON.stringify({ verdict: conflict ? 'conflict' : 'unrelated', confidence: conflict ? 0.92 : 0.1, explanation: conflict ? 'Moving login to Firebase reverses the Auth0 decision.' : '', issueQuote: conflict ? 'onto Firebase Authentication' : '' }) }] } }] };
  },
}});
mock.module('@forge/resolver', { defaultExport: class { constructor() { this.d = {}; } define(n, f) { this.d[n] = f; } getDefinitions() { return this.d; } } });

const app = await import('../src/index.js');
const { SAMPLE_ISSUES } = await import('../src/lib/sample.js');
const call = (n, payload, accountId = 'u-alice') => app.handler[n]({ payload, context: { accountId, extension: {} } });

test('full loop', async () => {
  await call('loadSample', {});
  const accepted = await call('listDecisions', { status: 'accepted' });
  assert.equal(accepted.length, 5);

  issues.set('DEMO-1', SAMPLE_ISSUES[0]);
  await app.onIssueEvent({ issue: { key: 'DEMO-1' } });
  assert.equal(comments.length, 1, 'one warning comment');
  assert.match(comments[0], /Use Auth0 for all customer login/);

  // Re-firing with unchanged content does not re-judge or re-comment.
  const calls = llmCalls;
  await app.onIssueEvent({ issue: { key: 'DEMO-1' } });
  assert.equal(llmCalls, calls);
  assert.equal(comments.length, 1);

  const panel = await call('getPanel', { issueKey: 'DEMO-1' });
  assert.equal(panel.warnings.length, 1);
  const w = panel.warnings[0];

  const r = await call('resolve', { issueKey: 'DEMO-1', decisionId: w.decisionId, action: 'propose', statement: 'Customer login moves to Firebase Auth', note: 'Acme contract ended' }, 'u-bob');
  assert.equal(r.warnings.length, 0, 'resolved warning is gone');
  assert.equal(r.proposal.status, 'proposed');
  assert.match(comments.at(-1), /\[~accountid:u-alice\]/, 'owner is mentioned');

  await call('setStatus', { id: r.proposal.id, status: 'accepted' });
  const old = (await call('listDecisions', {})).find((d) => d.id === w.decisionId);
  assert.equal(old.status, 'superseded');
  assert.equal(old.supersededBy, r.proposal.id);
});

test('unrelated issue stays quiet', async () => {
  issues.set('DEMO-3', SAMPLE_ISSUES[2]);
  const before = comments.length;
  await app.onIssueEvent({ issue: { key: 'DEMO-3' } });
  assert.equal(comments.length, before);
});

test('MCP/Rovo actions return useful text', async () => {
  const out = JSON.parse(await app.actionDecisionsForPath({ path: 'src/api/graphql/schema.ts' }));
  assert.ok(out.some((d) => /REST/.test(d.title)));
  const list = JSON.parse(await app.actionListDecisions({ query: 'stripe' }));
  assert.equal(list[0].title, 'Stripe is our only payment provider');
  const draft = JSON.parse(await app.actionCheckConflicts({ summary: 'Add PayPal checkout' }));
  assert.ok(Array.isArray(draft.conflicts));
});
