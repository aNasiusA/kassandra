// Stage 1 of the conflict check: cheaply narrow all decisions down to a few
// candidates worth asking the LLM about. Pure functions, no Forge imports.

const STOPWORDS = new Set(`a an and are as at be been but by can could do does for from has have how
i if in into is it its may might must not of on or our should so than that the their them then there
these they this to up us was we were what when where which while who will with would you your all any
also use using used new add adding added make making need needs needed want get set via per each`.split(/\s+/));

// Small synonym map so "Firebase" finds a decision written about "Auth0" + "auth provider",
// and "login" finds "authentication". Keys and values are normalised stems.
const SYNONYMS = {
  login: ['auth', 'authentication', 'signin', 'sso'],
  signin: ['auth', 'login'],
  auth: ['login', 'authentication', 'identity'],
  authentication: ['auth', 'login'],
  firebase: ['auth', 'database', 'backend'],
  auth0: ['auth', 'identity'],
  cognito: ['auth', 'identity'],
  okta: ['auth', 'identity', 'sso'],
  // Fictional vendors used by the sample project.
  aegis: ['auth', 'identity', 'sso'],
  hermes: ['auth', 'identity', 'backend'],
  obol: ['payment', 'billing', 'checkout'],
  coinpurse: ['payment', 'billing', 'checkout'],
  beacon: ['flag', 'feature', 'toggle'],
  db: ['database'],
  database: ['db', 'storage'],
  postgres: ['database', 'sql', 'postgresql'],
  postgresql: ['database', 'postgres'],
  mysql: ['database', 'sql'],
  mongo: ['database', 'nosql', 'mongodb'],
  mongodb: ['database', 'mongo'],
  dynamodb: ['database', 'nosql'],
  graphql: ['api'],
  rest: ['api'],
  grpc: ['api'],
  react: ['frontend', 'ui'],
  vue: ['frontend', 'ui'],
  angular: ['frontend', 'ui'],
  aws: ['cloud', 'hosting'],
  gcp: ['cloud', 'hosting'],
  azure: ['cloud', 'hosting'],
  kubernetes: ['k8s', 'deploy', 'hosting'],
  k8s: ['kubernetes'],
  payment: ['billing', 'checkout'],
  stripe: ['payment', 'billing'],
  paypal: ['payment', 'billing'],
  cache: ['caching', 'redis'],
  redis: ['cache'],
  queue: ['messaging', 'kafka', 'sqs'],
  kafka: ['queue', 'messaging'],
  monolith: ['architecture', 'microservice'],
  microservice: ['architecture', 'monolith'],
};

export function normalise(word) {
  let w = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (w.length > 4 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return w;
}

export function tokens(text) {
  if (!text) return [];
  return String(text)
    .split(/[^A-Za-z0-9]+/)
    .map(normalise)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

function expand(words) {
  const out = new Set(words);
  for (const w of words) for (const s of SYNONYMS[w] || []) out.add(s);
  return out;
}

export function decisionTerms(decision) {
  const explicit = (decision.keywords || []).flatMap(tokens);
  const text = tokens(`${decision.title} ${decision.statement}`);
  return { explicit: new Set(explicit), text: new Set(text) };
}

export function scopeMatches(decision, issue) {
  const scope = decision.scope || {};
  const hits = [];
  if (scope.projects?.length) {
    if (!scope.projects.includes(issue.projectKey)) return { excluded: true, hits };
    hits.push(`project ${issue.projectKey}`);
  }
  for (const c of scope.components || []) if ((issue.components || []).includes(c)) hits.push(`component ${c}`);
  for (const l of scope.labels || []) if ((issue.labels || []).includes(l)) hits.push(`label ${l}`);
  return { excluded: false, hits };
}

/**
 * Score every accepted decision against an issue and return the best candidates.
 * issue: { key, projectKey, summary, description, labels, components }
 */
export function findCandidates(issue, decisions, { limit = 5, minScore = 2 } = {}) {
  const issueWords = tokens(`${issue.summary} ${issue.summary} ${issue.description || ''}`);
  const issueSet = expand(issueWords);
  const results = [];

  for (const d of decisions) {
    if (d.status !== 'accepted') continue;
    const scope = scopeMatches(d, issue);
    if (scope.excluded) continue;

    const { explicit, text } = decisionTerms(d);
    const matched = new Set();
    let score = 0;
    for (const t of explicit) if (issueSet.has(t)) { score += 2; matched.add(t); }
    for (const t of text) if (!explicit.has(t) && issueSet.has(t)) { score += 1; matched.add(t); }
    score += scope.hits.length; // a matching component or label is a strong hint

    if (score >= minScore) results.push({ decision: d, score, matched: [...matched], scopeHits: scope.hits });
  }

  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Stable hash of the parts of an issue that the check depends on, to skip unchanged re-checks. */
export function contentHash(issue) {
  return hashString([issue.summary, issue.description, (issue.labels || []).join(','), (issue.components || []).join(',')].join('\u0001'));
}

export function hashString(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Glob-lite: "src/auth/**", "*.sql", "services/payments/". */
export function pathMatches(pattern, path) {
  const p = pattern.replace(/^\.?\//, '');
  const f = path.replace(/^\.?\//, '');
  if (p.endsWith('/')) return f.startsWith(p);
  const re = new RegExp('^' + p.split('**').map((s) => s.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('.*') + '$');
  return re.test(f) || f.startsWith(p + '/');
}

/** Decisions a coding agent should know before touching `path`: explicit path scope first, then topic hits. */
export function decisionsForPath(path, decisions) {
  const segs = new Set(expand(tokens(path.replace(/[/._-]/g, ' '))));
  const out = [];
  for (const d of decisions) {
    if (d.status !== 'accepted') continue;
    const byPath = (d.scope?.paths || []).filter((p) => pathMatches(p, path));
    const byTopic = [...decisionTerms(d).explicit].filter((t) => segs.has(t));
    if (byPath.length || byTopic.length) out.push({ decision: d, reason: byPath.length ? `path ${byPath[0]}` : `topic ${byTopic.join(', ')}`, strong: byPath.length > 0 });
  }
  return out.sort((a, b) => Number(b.strong) - Number(a.strong));
}

/**
 * Stable fingerprint of the accepted decisions a check is judged against. A saved check is stale
 * when this changes (a decision added, accepted, superseded, edited or deleted), even if the issue
 * itself did not. Only fields that affect matching or judging are included, so touching
 * `updatedAt` alone does not force a re-judge.
 */
export function decisionsVersion(decisions) {
  const parts = decisions
    .filter((d) => d.status === 'accepted')
    .map((d) => JSON.stringify([d.id, d.title, d.statement, d.rationale, d.keywords, d.scope, d.decidedAt]))
    .sort();
  return hashString(parts.join('\u0002'));
}
