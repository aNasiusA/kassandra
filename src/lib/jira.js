import apiModule, { route } from '@forge/api';

// @forge/api is CommonJS; unwrap its default export the same way under the bundler and Node.
const api = apiModule.default ?? apiModule;

// Flatten Atlassian Document Format to plain text for matching and prompts.
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  const inner = (node.content || []).map(adfToText).join(node.type === 'doc' ? '\n' : '');
  return ['paragraph', 'heading', 'listItem', 'blockquote', 'codeBlock'].includes(node.type) ? inner + '\n' : inner;
}

// [~accountid:X] becomes a real @mention, so the people named are notified.
const inlineAdf = (p) =>
  p.split(/(\[~accountid:[^\]]+\])/).filter(Boolean).map((part) => {
    const m = part.match(/^\[~accountid:([^\]]+)\]$/);
    return m ? { type: 'mention', attrs: { id: m[1] } } : { type: 'text', text: part };
  });

export const textToAdf = (text) => ({
  type: 'doc',
  version: 1,
  content: String(text).split('\n\n').map((p) => ({ type: 'paragraph', content: inlineAdf(p) })),
});

// asApp so triggers (no user) and panels behave the same.
export async function getIssue(issueIdOrKey) {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueIdOrKey}?fields=summary,description,labels,components,project,status`);
  if (!res.ok) throw new Error(`Jira ${res.status} reading ${issueIdOrKey}`);
  const j = await res.json();
  return {
    id: j.id,
    key: j.key,
    projectKey: j.fields.project?.key,
    summary: j.fields.summary || '',
    description: adfToText(j.fields.description).trim(),
    labels: j.fields.labels || [],
    components: (j.fields.components || []).map((c) => c.name),
  };
}

export async function addComment(issueIdOrKey, text) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueIdOrKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // In service spaces a plain API comment is a public reply that customers can read.
    // This property makes it an internal note there; other Jira spaces ignore it.
    body: JSON.stringify({ body: textToAdf(text), properties: [{ key: 'sd.public.comment', value: { internal: true } }] }),
  });
  if (!res.ok) throw new Error(`Jira ${res.status} commenting on ${issueIdOrKey}`);
}

// Created asUser by default: the issue trigger has ignoreSelf, so issues the app creates itself
// would never be checked. Acting as the clicking user makes sample issues behave like real ones.
export async function createIssue(projectKey, summary, description, { as = 'user' } = {}) {
  const client = as === 'app' ? api.asApp() : api.asUser();
  const meta = await client.requestJira(route`/rest/api/3/project/${projectKey}`);
  const project = await meta.json();
  const type = (project.issueTypes || []).find((t) => !t.subtask && /task/i.test(t.name)) || (project.issueTypes || []).find((t) => !t.subtask);
  const res = await client.requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { project: { key: projectKey }, summary, description: textToAdf(description), issuetype: { id: type.id } } }),
  });
  if (!res.ok) throw new Error(`Jira ${res.status} creating issue: ${await res.text()}`);
  return res.json();
}
