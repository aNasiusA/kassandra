// Detect: run the two-stage check for an issue and store the result.
import { findCandidates, contentHash } from './match.js';
import { judgeCandidates, isWarning } from './judge.js';
import { listDecisions, getCheck, saveCheck } from './store.js';
import { getIssue } from './jira.js';
import { ask } from './llm.js';

export async function checkIssue(issueIdOrKey, { force = false, issue: given } = {}) {
  const issue = given || (await getIssue(issueIdOrKey));
  const hash = contentHash(issue);
  const previous = await getCheck(issue.key);
  if (!force && previous?.hash === hash) return previous;

  const decisions = await listDecisions({ status: 'accepted' });
  const candidates = findCandidates(issue, decisions);
  const judged = candidates.length ? await judgeCandidates(issue, candidates, ask) : [];
  const byId = Object.fromEntries(decisions.map((d) => [d.id, d]));

  const check = {
    issueKey: issue.key,
    hash,
    checkedAt: new Date().toISOString(),
    decisionsConsidered: decisions.length,
    results: judged
      .filter((r) => r.verdict !== 'unrelated')
      .map((r) => ({ ...r, warning: isWarning(r), decision: summarise(byId[r.decisionId]) })),
    // Resolutions survive re-checks so a dismissed warning stays dismissed.
    resolutions: previous?.resolutions || {},
  };
  await saveCheck(issue.key, check);
  return check;
}

const summarise = (d) =>
  d && { id: d.id, title: d.title, statement: d.statement, rationale: d.rationale, owners: d.owners, source: d.source, decidedAt: d.decidedAt };

export function openWarnings(check) {
  return (check?.results || []).filter((r) => r.warning && !check.resolutions?.[r.decisionId]);
}
