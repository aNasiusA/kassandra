// Decision and check-result persistence in Forge KVS.
// Keys: decision:<id>   check:<issueKey>   notes:<source>
import { kvs, WhereConditions } from '@forge/kvs';
import { publishDecisions } from './shared.js';

const DECISION = 'decision:';
const CHECK = 'check:';
const NOTES = 'notes:';

export const STATUSES = ['proposed', 'accepted', 'superseded', 'rejected'];

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export async function listDecisions({ status } = {}) {
  const all = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(DECISION)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    all.push(...page.results.map((r) => r.value));
    cursor = page.nextCursor;
  } while (cursor);
  const filtered = status ? all.filter((d) => d.status === status) : all;
  return filtered.sort((a, b) => (b.decidedAt || b.createdAt).localeCompare(a.decidedAt || a.createdAt));
}

// Lists arrive as arrays or as comma-separated text from a form field.
const toList = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);

export const getDecision = (id) => kvs.get(DECISION + id);

export async function saveDecision(input, actorId) {
  const now = new Date().toISOString();
  const existing = input.id ? await getDecision(input.id) : null;
  const d = {
    id: input.id || newId(),
    title: String(input.title || '').trim(),
    statement: String(input.statement || '').trim(),
    rationale: String(input.rationale || '').trim(),
    keywords: toList(input.keywords).map((k) => k.toLowerCase()),
    scope: Object.fromEntries(['projects', 'components', 'labels', 'paths'].map((k) => [k, toList(input.scope?.[k])])),
    status: STATUSES.includes(input.status) ? input.status : 'proposed',
    owners: input.owners?.length ? input.owners : actorId ? [actorId] : [],
    source: input.source || { type: 'manual' },
    supersedes: input.supersedes || null,
    supersededBy: input.supersededBy || null,
    // The line from meeting notes that recorded the decision, when it was extracted from them.
    evidence: String(input.evidence || '').trim(),
    createdAt: existing?.createdAt || now,
    createdBy: existing?.createdBy || actorId || null,
    decidedAt: input.decidedAt || (input.status === 'accepted' ? now : existing?.decidedAt || null),
    updatedAt: now,
  };
  if (!d.title || !d.statement) throw new Error('A decision needs a title and a statement.');
  await kvs.set(DECISION + d.id, d);
  await publish();
  return d;
}

export async function setStatus(id, status, extra = {}) {
  const d = await getDecision(id);
  if (!d) throw new Error(`No decision ${id}`);
  const next = { ...d, ...extra, status, updatedAt: new Date().toISOString() };
  if (status === 'accepted' && !d.decidedAt) next.decidedAt = next.updatedAt;
  await kvs.set(DECISION + id, next);
  await publish();
  return next;
}

export async function deleteDecision(id) {
  await kvs.delete(DECISION + id);
  await publish();
}

// Every write refreshes the copy that Rovo and MCP calls in other installations read (shared.js).
// Writes only happen in the Jira installation: the agent actions refuse to save anywhere else.
export const publish = async () => publishDecisions(await listDecisions());

export const getCheck = (issueKey) => kvs.get(CHECK + issueKey);
export const saveCheck = (issueKey, check) => kvs.set(CHECK + issueKey, check);

// Last extraction from a notes source (e.g. confluence:<pageId>), so unchanged pages are not re-read.
export const getNotesRun = (source) => kvs.get(NOTES + source);
export const saveNotesRun = (source, run) => kvs.set(NOTES + source, run);
