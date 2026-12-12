// Meeting notes in, Proposed decisions out. Nothing extracted is enforced until an owner accepts it
// on the Decisions page, so a wrong guess by the model costs a click, never a false warning.
import { extractDecisions, looksLikeMeetingNotes, looksLikeNotesTitle } from './extract.js';
import { listDecisions, saveDecision, getNotesRun, saveNotesRun } from './store.js';
import { getPage, recentPages } from './confluence.js';
import { hashString } from './match.js';
import { ask } from './llm.js';

/**
 * Extract decisions from notes and save them as Proposed.
 * `source` is how the decisions record where they came from; `owners` decide on them.
 */
export async function importNotes({ text, title, source, owners }) {
  const notes = String(text || '').trim();
  if (!notes) throw new Error('There are no notes to read.');
  const existing = await listDecisions();
  // Rejected decisions are left out, so the team can re-propose them; anything else counts as known.
  const known = existing.filter((d) => d.status !== 'rejected').map((d) => d.title);
  const drafts = await extractDecisions(notes, known, ask, { title });
  const saved = [];
  for (const d of drafts) {
    saved.push(await saveDecision({ ...d, evidence: d.quote, status: 'proposed', source, owners }, owners?.[0]));
  }
  return saved;
}

/**
 * Read a Confluence page and import its decisions. Skipped when the page has not changed since the
 * last run, or (for the scan) when it does not look like meeting notes.
 */
export async function importConfluencePage(pageId, { actorId, force = false, onlyMeetingNotes = false } = {}) {
  const page = await getPage(pageId);
  const runKey = `confluence:${page.id}`;
  const hash = hashString(`${page.title}\u0001${page.text}`);
  const previous = await getNotesRun(runKey);
  if (!force && previous?.hash === hash) return { page, skipped: 'unchanged', decisions: [] };
  if (onlyMeetingNotes && !looksLikeMeetingNotes(page.title, page.text)) return { page, skipped: 'not meeting notes', decisions: [] };

  // The page owner made or recorded the decisions, so they accept them. Someone importing by hand
  // takes that role instead.
  const owner = actorId || page.ownerId;
  const decisions = await importNotes({
    text: page.text,
    title: page.title,
    source: { type: 'confluence', ref: page.id, title: page.title, url: page.url },
    owners: owner ? [owner] : [],
  });
  await saveNotesRun(runKey, { hash, at: new Date().toISOString(), decisionIds: [...(previous?.decisionIds || []), ...decisions.map((d) => d.id)] });
  return { page, decisions };
}

// The scan runs every five minutes; looking back further than that covers a late or missed run.
// Pages already read are skipped by their content hash, so the overlap costs no LLM calls.
export const SCAN_LOOKBACK_MS = 30 * 60 * 1000;

/**
 * Import decisions from Confluence pages edited recently that look like meeting notes.
 * Runs in the Jira installation: Forge keeps storage per installation, so a Confluence-side trigger
 * would save decisions the Jira panel and Decisions page never see.
 */
export async function scanRecentPages({ now = Date.now(), lookbackMs = SCAN_LOOKBACK_MS } = {}) {
  const since = now - lookbackMs;
  const pages = (await recentPages()).filter(
    (p) => looksLikeNotesTitle(p.title) && (!p.lastModified || Date.parse(p.lastModified) >= since),
  );
  const summary = { considered: pages.length, proposed: 0, skipped: 0, failed: 0 };
  // One page at a time keeps LLM use predictable; a failing page does not stop the others.
  for (const p of pages) {
    try {
      const r = await importConfluencePage(p.id, { onlyMeetingNotes: true });
      if (r.skipped) summary.skipped++;
      summary.proposed += r.decisions.length;
    } catch (e) {
      summary.failed++;
      console.error(`Kassandra notes scan failed for page ${p.id}:`, e?.message || e);
    }
  }
  return summary;
}
