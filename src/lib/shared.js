// Forge storage is per installation. The app is installed in Jira and Confluence, and Rovo / MCP
// calls can run in the Confluence installation, whose storage has no decisions. So the Jira side
// publishes a compact copy of the decisions to a Jira app property, which every installation of
// the app on the site can read through the Jira REST API.
import apiModule, { route } from '@forge/api';

const api = apiModule.default ?? apiModule;

export const SHARED_KEY = 'kassandra-decisions';
const LIMIT = 30000; // the property limit is 32768 characters of JSON

/** True when this call runs in the Jira installation (or nothing says otherwise, e.g. the UI resolver). */
export const inJira = (context) => {
  const install = String(context?.installContext || '');
  return !install || install.includes(':jira:');
};

const compact = (d) => ({
  id: d.id,
  title: d.title,
  statement: d.statement,
  rationale: d.rationale,
  keywords: d.keywords,
  scope: d.scope,
  status: d.status,
  decidedAt: d.decidedAt,
  createdAt: d.createdAt,
  source: d.source?.type ? { type: d.source.type } : undefined,
});

/**
 * The copy to publish: accepted decisions first, then proposed, then the rest. Decisions that do
 * not fit lose their rationale before they are dropped, so accepted ones are always kept whole.
 */
export function snapshot(decisions) {
  const rank = { accepted: 0, proposed: 1, superseded: 2, rejected: 3 };
  const sorted = [...decisions].sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9));
  const out = [];
  let size = 64;
  for (const d of sorted) {
    let c = compact(d);
    let n = JSON.stringify(c).length + 1;
    if (size + n > LIMIT && d.status !== 'accepted') {
      c = { ...c, rationale: '' };
      n = JSON.stringify(c).length + 1;
    }
    if (size + n > LIMIT) continue;
    out.push(c);
    size += n;
  }
  return { publishedAt: new Date().toISOString(), decisions: out };
}

/** Jira side: write the copy. Failures are logged, never thrown, so saving a decision still works. */
export async function publishDecisions(decisions) {
  try {
    const res = await api.asApp().requestJira(route`/rest/forge/1/app/properties/${SHARED_KEY}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot(decisions)),
    });
    if (!res.ok) console.warn(`Kassandra: publishing decisions failed (${res.status}) ${await res.text?.().catch(() => '')}`);
    else console.log(`Kassandra: published ${decisions.length} decisions (${res.status})`);
  } catch (e) {
    console.warn(`Kassandra: publishing decisions failed (${e.message})`);
  }
}

/** Any installation: read the copy the Jira side published. */
export async function readSharedDecisions({ status } = {}) {
  const res = await api.asApp().requestJira(route`/rest/forge/1/app/properties/${SHARED_KEY}`);
  if (res.status === 404) {
    console.log('Kassandra: no shared copy of the decisions yet (404)');
    return [];
  }
  if (!res.ok) throw new Error(`Could not read the team's decisions from Jira (${res.status}).`);
  const body = await res.json();
  // The property comes back with its value as a JSON string.
  const value = typeof body?.value === 'string' ? JSON.parse(body.value) : body?.value;
  const all = value?.decisions || [];
  console.log(`Kassandra: read ${all.length} shared decisions (${res.status})`);
  return status ? all.filter((d) => d.status === status) : all;
}
