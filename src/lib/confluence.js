import apiModule, { route } from '@forge/api';
import { adfToText } from './jira.js';

// @forge/api is CommonJS; unwrap its default export the same way under the bundler and Node.
const api = apiModule.default ?? apiModule;

/** Page id from a Confluence link (…/pages/123456/Title or ?pageId=123456), or a bare id. */
export function pageIdFrom(input) {
  const s = String(input || '').trim();
  if (/^\d+$/.test(s)) return s;
  return s.match(/\/pages\/(\d+)/)?.[1] || s.match(/[?&]pageId=(\d+)/)?.[1] || null;
}

// asApp so the trigger (no user) and the Decisions page read pages the same way.
export async function getPage(id) {
  const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${id}?body-format=atlas_doc_format`);
  if (!res.ok) throw new Error(`Confluence ${res.status} reading page ${id}`);
  const j = await res.json();
  let doc = j.body?.atlas_doc_format?.value;
  try { doc = typeof doc === 'string' ? JSON.parse(doc) : doc; } catch { doc = null; }
  const base = j._links?.base || '';
  return {
    id: String(j.id),
    title: j.title || '',
    text: adfToText(doc).trim(),
    ownerId: j.ownerId || j.authorId || null,
    url: j._links?.webui ? `${base}${j._links.webui}` : null,
  };
}

/** Most recently edited pages, newest first: [{ id, title, lastModified }]. */
export async function recentPages({ limit = 25 } = {}) {
  const cql = 'type=page order by lastmodified desc';
  const res = await api.asApp().requestConfluence(route`/wiki/rest/api/search?cql=${cql}&limit=${limit}`);
  if (!res.ok) throw new Error(`Confluence ${res.status} searching recent pages`);
  const j = await res.json();
  return (j.results || [])
    .filter((r) => r.content?.type === 'page')
    .map((r) => ({ id: String(r.content.id), title: r.content.title || r.title || '', lastModified: r.lastModified || null }));
}
