// "Load sample project": decisions a judge can see firing on a blank site.
// Dates are relative so the demo never looks stale.

const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString();

export const SAMPLE_DECISIONS = [
  {
    title: 'Use Auth0 for all customer login',
    statement: 'All customer-facing authentication goes through Auth0. We do not run our own auth or adopt another identity provider.',
    rationale: 'Acme Bank requires SOC 2 Type II and SAML SSO by contract. Auth0 is already certified; Firebase Auth would need a new security review (about 6 weeks).',
    keywords: ['auth', 'login', 'authentication', 'auth0', 'identity', 'sso'],
    decidedAt: daysAgo(94),
  },
  {
    title: 'PostgreSQL is the system of record',
    statement: 'Persistent business data lives in PostgreSQL. No new primary datastores without an architecture review.',
    rationale: 'One backup, migration and audit story. Two past NoSQL stores were retired after drift between copies.',
    keywords: ['database', 'postgres', 'datastore', 'mongodb', 'dynamodb', 'storage'],
    decidedAt: daysAgo(210),
  },
  {
    title: 'REST for public API, no GraphQL',
    statement: 'The public API stays REST with OpenAPI specs. GraphQL is not exposed to customers.',
    rationale: 'Partners generate SDKs from OpenAPI. Rate limiting and caching are built around REST routes.',
    keywords: ['api', 'graphql', 'rest', 'openapi', 'endpoint'],
    decidedAt: daysAgo(150),
  },
  {
    title: 'Stripe is our only payment provider',
    statement: 'All card payments go through Stripe. Do not integrate other payment processors.',
    rationale: 'PCI scope is limited to Stripe Elements. Finance reconciles from a single Stripe export.',
    keywords: ['payment', 'stripe', 'billing', 'checkout', 'paypal', 'card'],
    decidedAt: daysAgo(60),
  },
  {
    title: 'Feature flags through LaunchDarkly only',
    statement: 'Runtime feature toggles use LaunchDarkly. No home-grown flag tables or env-var flags in production.',
    rationale: 'Flags in three systems caused the March outage when one was flipped and the others were not.',
    keywords: ['feature', 'flag', 'toggle', 'launchdarkly', 'rollout'],
    decidedAt: daysAgo(40),
  },
];

// Issues the sample loader creates so the warning fires immediately.
export const SAMPLE_ISSUES = [
  {
    summary: 'Migrate login to Firebase',
    description: 'Firebase Auth is cheaper and the mobile team already knows it. Move customer login off our current provider and onto Firebase Authentication.',
  },
  {
    summary: 'Add GraphQL endpoint for the partner dashboard',
    description: 'Partners keep asking for flexible queries. Expose a GraphQL endpoint alongside the REST API.',
  },
  {
    summary: 'Update password reset email copy',
    description: 'Marketing sent new wording for the reset email. Text change only.',
  },
];
