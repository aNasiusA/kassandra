// Detect: run the two-stage check for an issue and store the result.
import { findCandidates, contentHash, decisionsVersion } from './match.js';
import { judgeCandidates, isWarning } from './judge.js';
import { listDecisions, getCheck, saveCheck } from './store.js';
import { getIssue } from './jira.js';
import { ask } from './llm.js';

// A saved check is reused only while both the issue content and the accepted decision set are
// unchanged. Either one changing means the stored verdicts may be wrong, so we re-judge.
export async function checkIssue(issueIdOrKey, { force = false, issue: given, decisions: known, previous: prev } = {}) {
  const issue = given || (await getIssue(issueIdOrKey));
  const hash = contentHash(issue);
  const decisions = known || (await listDecisions({ status: 'accepted' }));
  const version = decisionsVersion(decisions);
  const previous = prev === undefined ? await getCheck(issue.key) : prev;
  if (!force && previous?.hash === hash && previous?.decisionsVersion === version) return previous;

  const candidates = findCandidates(issue, decisions);
  const judged = candidates.length ? await judgeCandidates(issue, candidates, ask) : [];
  const byId = Object.fromEntries(decisions.map((d) => [d.id, d]));

  const check = {
    issueKey: issue.key,
    hash,
    decisionsVersion: version,
    checkedAt: new Date().toISOString(),
    decisionsConsidered: decisions.length,
    results: judged
      .filter((r) => r.verdict !== 'unrelated')
      .map((r) => ({ ...r, warning: isWarning(r), decision: summarise(byId[r.decisionId]) })),
    // Resolutions survive re-checks so a dismissed warning stays dismissed.
    resolutions: previous?.resolutions || {},
    // Decisions already announced in a Jira comment, so the trigger comments once per conflict
    // no matter whether the panel or the trigger ran the check first.
    commented: previous?.commented || [],
  };
  await saveCheck(issue.key, check);
  return check;
}

/**
 * The saved check for an issue, re-run first if the accepted decisions changed since it was made.
 * Issue content changes reach us through the trigger; decision changes do not, so the panel checks.
 */
export async function currentCheck(issueKey) {
  const [previous, decisions] = await Promise.all([getCheck(issueKey), listDecisions({ status: 'accepted' })]);
  if (previous && previous.decisionsVersion === decisionsVersion(decisions)) return previous;
  return checkIssue(issueKey, { decisions, previous: previous ?? null });
}

const summarise = (d) =>
  d && { id: d.id, title: d.title, statement: d.statement, rationale: d.rationale, owners: d.owners, source: d.source, decidedAt: d.decidedAt };

export function openWarnings(check) {
  return (check?.results || []).filter((r) => r.warning && !check.resolutions?.[r.decisionId]);
}
