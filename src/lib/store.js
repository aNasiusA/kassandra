// Decision and check-result persistence in Forge KVS.
// Keys: decision:<id>   check:<issueKey>
import { kvs, WhereConditions } from '@forge/kvs';

const DECISION = 'decision:';
const CHECK = 'check:';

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

export const getDecision = (id) => kvs.get(DECISION + id);

export async function saveDecision(input, actorId) {
  const now = new Date().toISOString();
  const existing = input.id ? await getDecision(input.id) : null;
  const d = {
    id: input.id || newId(),
    title: String(input.title || '').trim(),
    statement: String(input.statement || '').trim(),
    rationale: String(input.rationale || '').trim(),
    keywords: (input.keywords || []).map((k) => String(k).trim().toLowerCase()).filter(Boolean),
    scope: { projects: [], components: [], labels: [], paths: [], ...(input.scope || {}) },
    status: STATUSES.includes(input.status) ? input.status : 'proposed',
    owners: input.owners?.length ? input.owners : actorId ? [actorId] : [],
    source: input.source || { type: 'manual' },
    supersedes: input.supersedes || null,
    supersededBy: input.supersededBy || null,
    createdAt: existing?.createdAt || now,
    createdBy: existing?.createdBy || actorId || null,
    decidedAt: input.decidedAt || (input.status === 'accepted' ? now : existing?.decidedAt || null),
    updatedAt: now,
  };
  if (!d.title || !d.statement) throw new Error('A decision needs a title and a statement.');
  await kvs.set(DECISION + d.id, d);
  return d;
}

export async function setStatus(id, status, extra = {}) {
  const d = await getDecision(id);
  if (!d) throw new Error(`No decision ${id}`);
  const next = { ...d, ...extra, status, updatedAt: new Date().toISOString() };
  if (status === 'accepted' && !d.decidedAt) next.decidedAt = next.updatedAt;
  await kvs.set(DECISION + id, next);
  return next;
}

export const deleteDecision = (id) => kvs.delete(DECISION + id);

export const getCheck = (issueKey) => kvs.get(CHECK + issueKey);
export const saveCheck = (issueKey, check) => kvs.set(CHECK + issueKey, check);
