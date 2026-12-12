import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findCandidates, contentHash } from '../src/lib/match.js';
import { parseVerdict, judgeCandidates, isWarning } from '../src/lib/judge.js';
import { SAMPLE_DECISIONS, SAMPLE_ISSUES } from '../src/lib/sample.js';

const decisions = SAMPLE_DECISIONS.map((d, i) => ({ ...d, id: `d${i}`, status: 'accepted', scope: {} }));
const issue = (i) => ({ key: `DEMO-${i}`, projectKey: 'DEMO', labels: [], components: [], ...SAMPLE_ISSUES[i] });

test('Hermes login issue finds the Aegis ID decision first', () => {
  const c = findCandidates(issue(0), decisions);
  assert.equal(c[0].decision.title, 'Use Aegis ID for all customer login');
});

test('GraphQL issue finds the REST decision first', () => {
  const c = findCandidates(issue(1), decisions);
  assert.equal(c[0].decision.title, 'REST for public API, no GraphQL');
});

test('copy change does not reach the LLM for unrelated decisions', () => {
  const c = findCandidates(issue(2), decisions);
  assert.ok(!c.some((x) => /Postgre|Obol Pay|GraphQL|Beacon/.test(x.decision.title)), JSON.stringify(c.map(x=>x.decision.title)));
});

test('proposed and out-of-scope decisions are skipped', () => {
  const ds = [{ ...decisions[0], status: 'proposed' }, { ...decisions[0], id: 'x', scope: { projects: ['OTHER'] } }];
  assert.equal(findCandidates(issue(0), ds).length, 0);
});

test('parseVerdict tolerates fenced JSON and rejects junk', () => {
  assert.equal(parseVerdict('```json\n{"verdict":"conflict","confidence":0.9,"explanation":"x"}\n```').verdict, 'conflict');
  assert.equal(parseVerdict('no idea'), null);
  assert.equal(parseVerdict('{"verdict":"maybe"}'), null);
});

test('LLM failure degrades to a non-warning', async () => {
  const c = findCandidates(issue(0), decisions);
  const r = await judgeCandidates(issue(0), c, async () => { throw new Error('quota'); });
  assert.ok(r.every((x) => !isWarning(x) && x.judgedBy === 'keywords'));
});

test('contentHash changes with content', () => {
  assert.notEqual(contentHash(issue(0)), contentHash({ ...issue(0), summary: 'x' }));
});

import { pathMatches, decisionsForPath } from '../src/lib/match.js';
test('path globs', () => {
  assert.ok(pathMatches('src/auth/**', 'src/auth/session/token.ts'));
  assert.ok(pathMatches('src/auth/', 'src/auth/x.ts'));
  assert.ok(pathMatches('*.sql', 'schema.sql'));
  assert.ok(!pathMatches('src/auth/**', 'src/billing/x.ts'));
});
test('decisions for an auth file include Aegis ID', () => {
  const r = decisionsForPath('src/auth/login.ts', decisions);
  assert.equal(r[0].decision.title, 'Use Aegis ID for all customer login');
  const ds = [{ ...decisions[3], scope: { paths: ['services/billing/**'] } }];
  assert.ok(decisionsForPath('services/billing/invoice.ts', ds)[0].strong);
});

import { decisionsVersion } from '../src/lib/match.js';
test('decisionsVersion tracks the accepted set, not order or bookkeeping', () => {
  const v = decisionsVersion(decisions);
  assert.equal(decisionsVersion([...decisions].reverse()), v, 'order does not matter');
  assert.equal(decisionsVersion(decisions.map((d) => ({ ...d, updatedAt: 'later' }))), v, 'updatedAt alone does not matter');
  assert.equal(decisionsVersion([...decisions, { ...decisions[0], id: 'p', status: 'proposed' }]), v, 'proposals do not count');
  assert.notEqual(decisionsVersion(decisions.slice(1)), v, 'removal / supersede');
  assert.notEqual(decisionsVersion([...decisions, { ...decisions[0], id: 'new' }]), v, 'addition');
  assert.notEqual(decisionsVersion(decisions.map((d, i) => (i ? d : { ...d, statement: 'changed' }))), v, 'edit');
});
