// Pull the decisions a team actually made out of meeting notes. Pure, no Forge imports: the
// `chat(system, user)` function is injected, as in judge.js.

export const EXTRACT_PROMPT = `You read a software team's meeting notes and list the decisions the team actually made.

A decision is a choice the team agreed on that should guide future work: a technology, a rule, a design, a policy, something they will or will not do. Do NOT list:
- topics that were only discussed, proposed or left open ("we should look into...", "TBD", questions)
- action items or tasks assigned to someone ("Sam to update the docs")
- status updates or facts about the past
- decisions that are already in the team's list of existing decisions (given below)

Reply with JSON only, no prose, in this exact shape:
{"decisions":[{"title":"short name, under 80 characters","statement":"what was decided, one or two plain sentences","rationale":"why, from the notes, or empty if the notes do not say","keywords":["3 to 6 lowercase topic words"],"quote":"the shortest phrase from the notes that records the decision","confidence":0.0-1.0}]}
Use only what the notes say. The statement and rationale restate the notes in plain words; do not add reasons, benefits or consequences the notes do not give (no "improves auditability", "enables better retries" unless the notes say so). A short rationale that sticks to the notes is better than a fuller one that guesses.
If the notes contain no decisions, reply {"decisions":[]}.`;

const MAX_NOTES = 12000;

export function buildExtractPrompt(notes, existingTitles = [], { title } = {}) {
  const lines = [
    'EXISTING DECISIONS (do not repeat these)',
    existingTitles.length ? existingTitles.map((t) => `- ${t}`).join('\n') : '(none)',
    '',
    'MEETING NOTES',
    title ? `Title: ${title}` : null,
    String(notes || '').slice(0, MAX_NOTES),
  ];
  return lines.filter((l) => l !== null).join('\n');
}

// Below this the model is guessing; those are dropped rather than shown as proposals.
export const EXTRACT_THRESHOLD = 0.6;

const key = (title) => String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Parse the model's reply into clean decision drafts, dropping weak, empty and duplicate ones. */
export function parseExtraction(text, existingTitles = []) {
  const m = String(text || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  let raw;
  try { raw = JSON.parse(m[0]); } catch { return null; }
  if (!Array.isArray(raw?.decisions)) return null;
  const seen = new Set(existingTitles.map(key));
  const out = [];
  for (const d of raw.decisions) {
    const title = String(d?.title || '').trim().slice(0, 120);
    const statement = String(d?.statement || '').trim();
    const confidence = Math.max(0, Math.min(1, Number(d?.confidence) || 0));
    if (!title || !statement || confidence < EXTRACT_THRESHOLD || seen.has(key(title))) continue;
    seen.add(key(title));
    out.push({
      title,
      statement,
      rationale: String(d.rationale || '').trim(),
      keywords: (Array.isArray(d.keywords) ? d.keywords : String(d.keywords || '').split(',')).map((k) => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 8),
      quote: String(d.quote || '').trim(),
      confidence,
    });
  }
  return out;
}

export async function extractDecisions(notes, existingTitles, chat, { title } = {}) {
  const reply = await chat(EXTRACT_PROMPT, buildExtractPrompt(notes, existingTitles, { title }), { maxTokens: 1500 });
  const drafts = parseExtraction(reply, existingTitles);
  if (!drafts) throw new Error('The AI reply could not be read. Try again, or log the decisions by hand.');
  return drafts;
}

// Cheap filter for the Confluence notes scan, so ordinary page edits cost no LLM call.
const MEETING_TITLE = /\b(meeting|notes|minutes|retro|retrospective|sync|standup|stand-up|planning|kick-?off|review|decision|decisions|adr|1:1|workshop)\b/i;
const DECISION_WORDS = /\b(decided|decision|agreed|we will|we'll|going forward|resolved|chose|chosen|settled on|approved)\b/i;

export const looksLikeNotesTitle = (title) => MEETING_TITLE.test(String(title || ''));

export function looksLikeMeetingNotes(title, text) {
  return looksLikeNotesTitle(title) && DECISION_WORDS.test(String(text || ''));
}
