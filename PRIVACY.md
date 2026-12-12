# Kassandra privacy policy

_Last updated: 12 December 2026_

Kassandra is an Atlassian Forge app for Jira and Confluence. It records a team's decisions and warns when new work goes against
one. This policy explains what the app stores and where.

## What Kassandra stores

All data is kept in Forge storage, which Atlassian hosts for the site the app is installed on. Kassandra has no servers,
database or storage of its own, and no data leaves the Atlassian platform.

- **Decisions**: title, statement, reasoning, keywords, scope (projects, components, labels, code paths), status and dates,
  and where the decision came from (a Jira issue key, or a Confluence page id, title and link, and the quoted line from it).
- **Atlassian account IDs** of the people involved: the owners of each decision, who created it, and who resolved a warning
  (followed, dismissed or proposed a change). Kassandra does not store names, email addresses or other profile details;
  Jira and Confluence show those from the account ID.
- **Check results** for Jira issues: which decisions an issue was compared with, the verdict and explanation, and a content hash
  used to avoid re-checking an unchanged issue.
- **Meeting-notes runs**: for Confluence pages that were read for decisions, a content hash and the ids of the decisions found,
  so unchanged pages are not read again.

## What Kassandra reads

To do its job the app reads, on the site where it is installed: Jira issue summaries, descriptions, labels and components;
recently edited Confluence pages whose titles look like meeting notes; and the decisions above. It writes comments on Jira
issues when it detects a conflict or a resolution, and creates three sample issues only when someone clicks
"Load sample project".

## AI processing

Issue text, meeting notes and decisions are sent to Forge LLM, Atlassian's hosted large language model service, to judge
whether work conflicts with a decision and to find decisions in notes. Kassandra uses no other AI provider and no external
API keys. See Atlassian's documentation for how Forge LLM handles data.

## Sharing

Kassandra does not sell, share or send data to any third party. Data is visible to users of the site according to their
Jira and Confluence permissions, and through the app's Rovo agent and Rovo MCP tools to users the site admin allows.

## Retention and deletion

Data stays in Forge storage until it is deleted. Decision owners can delete a decision from the Decisions page.
Uninstalling the app removes the app's Forge storage for that site, as Atlassian's Forge platform does for all apps.

## Contact

Questions: kasserteea@gmail.com
