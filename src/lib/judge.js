// Stage 2 of the conflict check: ask the LLM one narrow question per candidate.
// "Does doing THIS issue go against THIS decision?" A narrow question keeps false alarms down.

export const SYSTEM_PROMPT = `You check whether a piece of planned work contradicts a decision a software team already agreed on.

Answer only about the single decision you are given. A conflict means doing the work as described would reverse, ignore or work around the decision. Work that is merely on the same topic, or that follows the decision, is NOT a conflict. If the issue explicitly says it is revisiting or replacing the decision, it is still a conflict (the team should resolve it formally).

Reply with JSON only, no prose, in this exact shape:
{"verdict":"conflict"|"related"|"unrelated","confidence":0.0-1.0,"explanation":"one or two plain sentences a developer can read in a ticket","issueQuote":"the shortest phrase from the issue that causes the conflict, or empty"}`;

export function buildPrompt(issue, decision) {
  const lines = [
    'DECISION',
    `Title: ${decision.title}`,
    `Decision: ${decision.statement}`,
    decision.rationale ? `Reasoning: ${decision.rationale}` : null,
    decision.decidedAt ? `Decided: ${decision.decidedAt.slice(0, 10)}` : null,
    '',
    'PLANNED WORK (Jira issue)',
    `Key: ${issue.key}`,
    `Summary: ${issue.summary}`,
    `Description: ${(issue.description || '(none)').slice(0, 4000)}`,
  ];
  return lines.filter((l) => l !== null).join('\n');
}

export function parseVerdict(text) {
  const m = String(text || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const v = JSON.parse(m[0]);
    if (!['conflict', 'related', 'unrelated'].includes(v.verdict)) return null;
    const confidence = Math.max(0, Math.min(1, Number(v.confidence) || 0));
    return { verdict: v.verdict, confidence, explanation: String(v.explanation || ''), issueQuote: String(v.issueQuote || '') };
  } catch {
    return null;
  }
}

// Only a confident "conflict" gets shown as a warning; everything else is quiet.
export const CONFLICT_THRESHOLD = 0.6;

/**
 * Judge each candidate. `chat(system, user)` returns the model's text; injected so tests
 * and the no-LLM fallback can run without Forge.
 */
export async function judgeCandidates(issue, candidates, chat) {
  const settled = await Promise.allSettled(
    candidates.map(async (c) => {
      const raw = await chat(SYSTEM_PROMPT, buildPrompt(issue, c.decision));
      const v = parseVerdict(raw);
      if (!v) throw new Error('Unparseable verdict');
      return { decisionId: c.decision.id, ...v, matched: c.matched, judgedBy: 'llm' };
    }),
  );
  settled.forEach((s, i) => {
    if (s.status === 'rejected') console.error(`Kassandra judge failed for decision ${candidates[i].decision.id}:`, s.reason?.message || s.reason);
  });
  return settled.map((s, i) =>
    s.status === 'fulfilled'
      ? s.value
      : // Never claim a conflict we could not confirm: fall back to "related" so the panel can
        // still show the decision as context without raising an alarm.
        { decisionId: candidates[i].decision.id, verdict: 'related', confidence: 0, explanation: 'Shares topics with this issue. The AI check was unavailable, so this is not a confirmed conflict.', issueQuote: '', matched: candidates[i].matched, judgedBy: 'keywords', error: String(s.reason?.message || s.reason) },
  );
}

export function isWarning(result) {
  return result.verdict === 'conflict' && result.confidence >= CONFLICT_THRESHOLD;
}
