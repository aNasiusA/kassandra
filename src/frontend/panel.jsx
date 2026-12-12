import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, ButtonGroup, Heading, Inline, Lozenge, Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle,
  ModalTransition, SectionMessage, Spinner, Stack, Text, TextArea, Textfield, Label, User, xcss, useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const card = xcss({ padding: 'space.150', borderRadius: 'border.radius.200', borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid' });

const ago = (iso) => {
  if (!iso) return '';
  const d = Math.round((Date.now() - new Date(iso)) / 864e5);
  return d < 1 ? 'today' : d < 45 ? `${d} days ago` : `${Math.round(d / 30)} months ago`;
};

function Warning({ w, onResolve, busy }) {
  const d = w.decision;
  return (
    <SectionMessage appearance="warning" title={`Goes against: ${d.title}`}>
      <Stack space="space.100">
        <Text>{w.explanation}</Text>
        {w.issueQuote ? <Text size="small">Issue says: <Text as="em">“{w.issueQuote}”</Text></Text> : null}
        <Box xcss={card}>
          <Stack space="space.075">
            <Text weight="semibold">The decision</Text>
            <Text>{d.statement}</Text>
            {d.rationale ? <Text color="color.text.subtle">Why: {d.rationale}</Text> : null}
            <Inline space="space.100" alignBlock="center">
              <Text size="small" color="color.text.subtlest">Decided {ago(d.decidedAt)}</Text>
              {(d.owners || []).slice(0, 2).map((o) => <User key={o} accountId={o} />)}
            </Inline>
          </Stack>
        </Box>
        <ButtonGroup label="Resolve">
          <Button appearance="primary" isDisabled={busy} onClick={() => onResolve(w, 'follow')}>Follow the decision</Button>
          <Button isDisabled={busy} onClick={() => onResolve(w, 'propose')}>Propose a change</Button>
          <Button appearance="subtle" isDisabled={busy} onClick={() => onResolve(w, 'dismiss')}>Not a conflict</Button>
        </ButtonGroup>
      </Stack>
    </SectionMessage>
  );
}

function ProposeModal({ w, onClose, onSubmit }) {
  const [statement, setStatement] = useState('');
  const [why, setWhy] = useState('');
  return (
    <Modal onClose={onClose}>
      <ModalHeader><ModalTitle>Propose a change to “{w.decision.title}”</ModalTitle></ModalHeader>
      <ModalBody>
        <Stack space="space.150">
          <Text>The decision owners will be asked to accept or reject this. If accepted, the old decision is marked Superseded.</Text>
          <Label labelFor="stmt">New decision</Label>
          <Textfield id="stmt" value={statement} onChange={(e) => setStatement(e.target.value)} placeholder="e.g. Customer login moves to Firebase Auth" />
          <Label labelFor="why">What changed since it was decided?</Label>
          <TextArea id="why" value={why} onChange={(e) => setWhy(e.target.value)} />
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Cancel</Button>
        <Button appearance="primary" isDisabled={!statement.trim()} onClick={() => onSubmit(statement, why)}>Send proposal</Button>
      </ModalFooter>
    </Modal>
  );
}

function App() {
  const ctx = useProductContext();
  const issueKey = ctx?.extension?.issue?.key;
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [proposing, setProposing] = useState(null);

  const run = async (fn, payload) => {
    setBusy(true); setError(null);
    try { setState(await invoke(fn, { issueKey, ...payload })); } catch (e) { setError(e.message || String(e)); }
    setBusy(false);
  };

  useEffect(() => { if (issueKey) run('getPanel'); }, [issueKey]);

  const onResolve = (w, action) => (action === 'propose' ? setProposing(w) : run('resolve', { decisionId: w.decisionId, action }));

  if (!state && !error) return <Inline space="space.100" alignBlock="center"><Spinner size="small" /><Text>Checking past decisions…</Text></Inline>;

  const { check, warnings = [], proposals = [] } = state || {};
  const related = (check?.results || []).filter((r) => !r.warning);
  // Proposals get their own messages below, so the Resolved list only shows follow and dismiss.
  const resolved = (check?.results || []).filter((r) => r.warning && check.resolutions?.[r.decisionId] && check.resolutions[r.decisionId].action !== 'propose');
  const pending = proposals.filter((p) => p.status === 'proposed');
  const accepted = proposals.filter((p) => p.status === 'accepted');
  const rejected = proposals.filter((p) => p.status === 'rejected');
  const allClear = check && !warnings.length && !pending.length;

  return (
    <Stack space="space.200">
      {error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : null}

      {rejected.map((p) => (
        <SectionMessage key={p.proposalId} appearance="error" title={`Change rejected: ${p.decisionTitle}`}>
          <Text>The decision owner kept the current decision, so it still applies to this issue.</Text>
        </SectionMessage>
      ))}

      {warnings.map((w) => <Warning key={w.decisionId} w={w} onResolve={onResolve} busy={busy} />)}

      {pending.map((p) => (
        <SectionMessage key={p.proposalId} appearance="information" title="Change proposed: waiting for the decision owner">
          <Stack space="space.100">
            <Text>This issue goes against “{p.decisionTitle}”. That decision still applies until an owner accepts the change.</Text>
            <Box xcss={card}>
              <Stack space="space.075">
                <Text weight="semibold">Proposed</Text>
                <Text>{p.statement}</Text>
                <Inline space="space.100" alignBlock="center">
                  <Text size="small" color="color.text.subtlest">Proposed {ago(p.at)} · owner</Text>
                  {p.owners.slice(0, 2).map((o) => <User key={o} accountId={o} />)}
                </Inline>
              </Stack>
            </Box>
          </Stack>
        </SectionMessage>
      ))}

      {allClear && accepted.length ? (
        <SectionMessage appearance="success" title="Decision updated">
          <Stack space="space.075">
            {accepted.map((p) => (
              <Text key={p.proposalId}>“{p.decisionTitle}” was replaced by the change proposed here: {p.statement}</Text>
            ))}
            <Text>This issue now fits the team's current decisions.</Text>
          </Stack>
        </SectionMessage>
      ) : null}

      {allClear && !accepted.length ? (
        <SectionMessage appearance="success" title="No conflicts with past decisions">
          <Text>Checked against {check.decisionsConsidered} accepted decision{check.decisionsConsidered === 1 ? '' : 's'}.</Text>
        </SectionMessage>
      ) : null}

      {resolved.length ? (
        <Stack space="space.050">
          <Heading size="xsmall">Resolved</Heading>
          {resolved.map((r) => (
            <Inline key={r.decisionId} space="space.100" alignBlock="center">
              <Lozenge appearance={{ follow: 'success', dismiss: 'default' }[check.resolutions[r.decisionId].action]}>
                {{ follow: 'Following', dismiss: 'Dismissed' }[check.resolutions[r.decisionId].action]}
              </Lozenge>
              <Text>{r.decision.title}</Text>
            </Inline>
          ))}
        </Stack>
      ) : null}

      {related.length ? (
        <Stack space="space.050">
          <Heading size="xsmall">Related decisions</Heading>
          {related.map((r) => <Text key={r.decisionId}>• {r.decision.title}</Text>)}
        </Stack>
      ) : null}

      <Inline space="space.100" alignBlock="center">
        <Button appearance="subtle" spacing="compact" isDisabled={busy} onClick={() => run('recheck')}>Check again</Button>
        {busy ? <Spinner size="small" /> : <Text size="small" color="color.text.subtlest">Last checked {check ? new Date(check.checkedAt).toLocaleTimeString() : '—'}</Text>}
      </Inline>

      <ModalTransition>
        {proposing ? (
          <ProposeModal
            w={proposing}
            onClose={() => setProposing(null)}
            onSubmit={(statement, why) => { setProposing(null); run('resolve', { decisionId: proposing.decisionId, action: 'propose', statement, note: why }); }}
          />
        ) : null}
      </ModalTransition>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
