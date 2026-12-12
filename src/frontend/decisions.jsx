import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, EmptyState, Link, Form, FormFooter, FormSection, Heading, Inline, Label, Lozenge, Modal, ModalBody, ModalFooter,
  ModalHeader, ModalTitle, ModalTransition, SectionMessage, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Text, TextArea,
  Textfield, useForm, xcss, useProductContext, RequiredAsterisk, ErrorMessage,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const row = xcss({ padding: 'space.150', borderBottomColor: 'color.border', borderBottomWidth: 'border.width', borderBottomStyle: 'solid' });
const fullWidth = xcss({ width: '100%' });
const emptyPad = xcss({ paddingBlock: 'space.200' });
const STATUS_LOZENGE = { accepted: 'success', proposed: 'inprogress', superseded: 'moved', rejected: 'removed' };

const csv = (list) => (list || []).join(', ');

// Logs a new decision, or edits `decision` when one is given.
function DecisionModal({ decision, onClose, onSaved }) {
  const editing = Boolean(decision);
  const { handleSubmit, register, getFieldId, formState } = useForm({
    defaultValues: editing
      ? {
          title: decision.title,
          statement: decision.statement,
          rationale: decision.rationale,
          keywords: csv(decision.keywords),
          paths: csv(decision.scope?.paths),
          labels: csv(decision.scope?.labels),
          components: csv(decision.scope?.components),
        }
      : undefined,
  });
  const [error, setError] = useState(null);
  const save = async (v) => {
    setError(null);
    const fields = {
      title: v.title,
      statement: v.statement,
      rationale: v.rationale || '',
      keywords: v.keywords || '',
      scope: { paths: v.paths || '', labels: v.labels || '', components: v.components || '' },
    };
    try {
      onSaved(await invoke('saveDecision', editing ? { id: decision.id, ...fields } : { ...fields, status: 'accepted' }));
    } catch (e) {
      setError(e?.message || String(e));
    }
  };
  return (
    <Modal onClose={onClose}>
      <Form onSubmit={handleSubmit(save)}>
        <ModalHeader><ModalTitle>{editing ? 'Edit decision' : 'Log a decision'}</ModalTitle></ModalHeader>
        <ModalBody>
          <FormSection>
            {error ? <SectionMessage appearance="error" title="Could not save the decision"><Text>{error}</Text></SectionMessage> : null}
            <Label labelFor={getFieldId('title')}>Title <RequiredAsterisk /></Label>
            <Textfield {...register('title', { required: true })} placeholder="Use Auth0 for all customer login" />
            {formState.errors.title ? <ErrorMessage>Give it a short title.</ErrorMessage> : null}
            <Label labelFor={getFieldId('statement')}>What was decided <RequiredAsterisk /></Label>
            <TextArea {...register('statement', { required: true })} />
            {formState.errors.statement ? <ErrorMessage>Say what was decided.</ErrorMessage> : null}
            <Label labelFor={getFieldId('rationale')}>Why</Label>
            <TextArea {...register('rationale')} placeholder="The reasoning future teammates will need" />
            <Label labelFor={getFieldId('keywords')}>Keywords (comma separated)</Label>
            <Textfield {...register('keywords')} placeholder="auth, login, sso" />
          </FormSection>
          <FormSection>
            <Text weight="semibold">Where it applies (optional)</Text>
            <Label labelFor={getFieldId('paths')}>Code paths (comma separated)</Label>
            <Textfield {...register('paths')} placeholder="src/auth/**, services/login/" />
            <Label labelFor={getFieldId('labels')}>Jira labels (comma separated)</Label>
            <Textfield {...register('labels')} placeholder="security, login" />
            <Label labelFor={getFieldId('components')}>Jira components (comma separated)</Label>
            <Textfield {...register('components')} placeholder="Identity, Mobile app" />
          </FormSection>
        </ModalBody>
        <ModalFooter>
          <Button appearance="subtle" onClick={onClose}>Cancel</Button>
          <Button appearance="primary" type="submit">{editing ? 'Save changes' : 'Save as accepted'}</Button>
        </ModalFooter>
      </Form>
    </Modal>
  );
}

function DeleteModal({ decision, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const remove = async () => {
    setBusy(true); setError(null);
    try {
      await invoke('deleteDecision', { id: decision.id });
      onDeleted();
    } catch (e) {
      setError(e?.message || String(e));
      setBusy(false);
    }
  };
  return (
    <Modal onClose={onClose}>
      <ModalHeader><ModalTitle appearance="danger">Delete “{decision.title}”?</ModalTitle></ModalHeader>
      <ModalBody>
        <Stack space="space.100">
          {error ? <SectionMessage appearance="error" title="Could not delete the decision"><Text>{error}</Text></SectionMessage> : null}
          <Text>This removes the decision for everyone and cannot be undone. Issues will no longer be checked against it.</Text>
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Cancel</Button>
        <Button appearance="danger" isDisabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Delete'}</Button>
      </ModalFooter>
    </Modal>
  );
}

// Paste meeting notes or a Confluence page link; what the AI finds is saved as Proposed.
function ImportModal({ onClose, onImported }) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async () => {
    setBusy(true); setError(null);
    try {
      onImported(await invoke('importNotes', { input }));
    } catch (e) {
      setError(e?.message || String(e));
      setBusy(false);
    }
  };
  return (
    <Modal onClose={onClose}>
      <ModalHeader><ModalTitle>Find decisions in meeting notes</ModalTitle></ModalHeader>
      <ModalBody>
        <Stack space="space.100">
          {error ? <SectionMessage appearance="error" title="Could not read the notes"><Text>{error}</Text></SectionMessage> : null}
          <Text>Paste a Confluence page link, or the notes themselves. Kassandra lists the decisions it finds under Proposed; nothing is enforced until you accept it.</Text>
          <Label labelFor="notes-input">Notes or page link</Label>
          <TextArea id="notes-input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="https://your-site.atlassian.net/wiki/spaces/ENG/pages/123456/Architecture+sync" />
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Cancel</Button>
        <Button appearance="primary" isDisabled={busy || !input.trim()} onClick={run}>{busy ? 'Reading…' : 'Find decisions'}</Button>
      </ModalFooter>
    </Modal>
  );
}

// Ask "would this clash with anything we decided?" before a ticket exists. Nothing is saved.
function CheckModal({ onClose }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [results, setResults] = useState(null);
  const run = async () => {
    setBusy(true); setError(null); setResults(null);
    try {
      setResults(await invoke('checkIdea', { text }));
    } catch (e) {
      setError(e?.message || String(e));
    }
    setBusy(false);
  };
  const conflicts = (results || []).filter((r) => r.warning);
  const related = (results || []).filter((r) => !r.warning);
  return (
    <Modal onClose={onClose}>
      <ModalHeader><ModalTitle>Check an idea</ModalTitle></ModalHeader>
      <ModalBody>
        <Stack space="space.100">
          <Text>Describe planned work in a line or two. Kassandra checks it against every accepted decision. Nothing is saved.</Text>
          <Label labelFor="idea-input">Planned work</Label>
          <TextArea id="idea-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add an HTTP callback from Orders to Shipping when an order is paid" />
          {error ? <SectionMessage appearance="error" title="Could not check the idea"><Text>{error}</Text></SectionMessage> : null}
          {results && !results.length ? (
            <SectionMessage appearance="success" title="No conflicts"><Text>Nothing the team decided stands in the way of this.</Text></SectionMessage>
          ) : null}
          {conflicts.map((r) => (
            <SectionMessage key={r.decisionId} appearance="warning" title={`Goes against: ${r.title}`}>
              <Stack space="space.050">
                <Text>{r.explanation}</Text>
                {r.rationale ? <Text color="color.text.subtle">The team's reasoning: {r.rationale}</Text> : null}
                {r.decidedAt ? <Text size="small" color="color.text.subtlest">Decided {r.decidedAt.slice(0, 10)}</Text> : null}
              </Stack>
            </SectionMessage>
          ))}
          {related.length ? (
            <Text size="small" color="color.text.subtle">Related, not a conflict: {related.map((r) => r.title).join(' · ')}</Text>
          ) : null}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>Close</Button>
        <Button appearance="primary" isDisabled={busy || !text.trim()} onClick={run}>{busy ? 'Checking…' : 'Check'}</Button>
      </ModalFooter>
    </Modal>
  );
}

const sourceLabel = (s) => {
  switch (s?.type) {
    case 'jira': return `From ${s.ref}`;
    case 'sample': return 'Sample';
    case 'confluence': return null; // rendered as a link
    case 'notes': return 'From pasted meeting notes';
    case 'rovo': return 'Logged with Rovo';
    default: return 'Logged manually';
  }
};

function DecisionRow({ d, all, canEdit, onStatus, onEdit, onDelete }) {
  const replaces = d.supersedes && all.find((x) => x.id === d.supersedes);
  const scope = [
    ['Paths', d.scope?.paths], ['Labels', d.scope?.labels], ['Components', d.scope?.components], ['Projects', d.scope?.projects],
  ].filter(([, v]) => v?.length).map(([k, v]) => `${k}: ${v.join(', ')}`).join(' · ');
  return (
    <Box xcss={row}>
      <Stack space="space.075">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={STATUS_LOZENGE[d.status]}>{d.status}</Lozenge>
          <Text weight="semibold">{d.title}</Text>
        </Inline>
        <Text>{d.statement}</Text>
        {d.rationale ? <Text color="color.text.subtle">Why: {d.rationale}</Text> : null}
        {d.evidence ? <Text size="small" color="color.text.subtle">Notes say: <Text as="em">“{d.evidence}”</Text></Text> : null}
        {replaces ? <Text size="small">Replaces: {replaces.title}</Text> : null}
        {scope ? <Text size="small" color="color.text.subtle">Applies to {scope}</Text> : null}
        <Text size="small" color="color.text.subtlest">
          {d.source?.type === 'confluence'
            ? (d.source.url ? <>From <Link href={d.source.url} openNewTab>{d.source.title || 'a Confluence page'}</Link></> : `From ${d.source.title || 'a Confluence page'}`)
            : sourceLabel(d.source)}
          {d.decidedAt ? ` · decided ${d.decidedAt.slice(0, 10)}` : ''}
        </Text>
        <Inline space="space.100" alignBlock="center">
          {d.status === 'proposed' ? (
            <>
              <Button spacing="compact" appearance="primary" onClick={() => onStatus(d.id, 'accepted')}>Accept</Button>
              <Button spacing="compact" appearance="subtle" onClick={() => onStatus(d.id, 'rejected')}>Reject</Button>
            </>
          ) : null}
          {canEdit ? (
            <>
              <Button spacing="compact" appearance="subtle" onClick={() => onEdit(d)}>Edit</Button>
              <Button spacing="compact" appearance="subtle" onClick={() => onDelete(d)}>Delete</Button>
            </>
          ) : null}
        </Inline>
      </Stack>
    </Box>
  );
}

function App() {
  const ctx = useProductContext();
  const projectKey = ctx?.extension?.project?.key;
  const [decisions, setDecisions] = useState(null);
  const [logging, setLogging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [loadingSample, setLoadingSample] = useState(false);
  const [notice, setNotice] = useState(null);

  const [loadError, setLoadError] = useState(null);
  const refresh = async () => {
    try {
      setDecisions(await invoke('listDecisions'));
      setLoadError(null);
    } catch (e) {
      setLoadError(e?.message || String(e));
    }
  };
  useEffect(() => { refresh(); }, []);

  const [statusError, setStatusError] = useState(null);
  const onStatus = async (id, status) => {
    setStatusError(null);
    try {
      await invoke('setStatus', { id, status });
    } catch (e) {
      setStatusError(e?.message || String(e));
    }
    refresh();
  };
  const loadSample = async () => {
    setLoadingSample(true);
    try {
      const r = await invoke('loadSample', { projectKey });
      setNotice(`${r.added ? `Added ${r.added} sample decision${r.added === 1 ? '' : 's'}` : 'Sample decisions already loaded'}${r.issues.length ? ` and created ${r.issues.join(', ')}. Open ${r.issues[0]} to see Kassandra catch it.` : '.'}`);
    } catch (e) { setNotice(`Could not load the sample: ${e.message}`); }
    setLoadingSample(false);
    refresh();
  };

  if (loadError && !decisions) {
    return (
      <SectionMessage appearance="error" title="Could not load decisions">
        <Text>{loadError}</Text>
        <Button onClick={refresh}>Try again</Button>
      </SectionMessage>
    );
  }
  if (!decisions) return <Spinner label="Loading decisions" />;
  const by = (s) => decisions.filter((d) => d.status === s);
  // A TabPanel lays its children out in a row, so the rows need their own full-width column.
  const list = (items) => (
    <Box xcss={fullWidth}>
      {items.length ? (
        <Stack space="space.0">
          {items.map((d) => (
            <DecisionRow key={d.id} d={d} all={decisions} canEdit={Boolean(ctx?.accountId) && (d.owners || []).includes(ctx.accountId)} onStatus={onStatus} onEdit={setEditing} onDelete={setDeleting} />
          ))}
        </Stack>
      ) : <Box xcss={emptyPad}><Text color="color.text.subtlest">Nothing here.</Text></Box>}
    </Box>
  );

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Heading size="medium">Team decisions</Heading>
        <Inline space="space.100">
          <Button onClick={loadSample} isDisabled={loadingSample}>{loadingSample ? 'Loading…' : 'Load sample project'}</Button>
          <Button onClick={() => setChecking(true)}>Check an idea</Button>
          <Button onClick={() => setImporting(true)}>Import from notes</Button>
          <Button appearance="primary" onClick={() => setLogging(true)}>Log decision</Button>
        </Inline>
      </Inline>
      {notice ? <SectionMessage appearance="information"><Text>{notice}</Text></SectionMessage> : null}
      {statusError ? (
        <SectionMessage appearance="error" title="Could not update the proposal">
          <Text>{statusError}</Text>
        </SectionMessage>
      ) : null}

      {!decisions.length ? (
        <EmptyState
          header="No decisions yet"
          description="Log the decisions your team has made, import them from meeting notes, or load a sample project to see Kassandra catch a conflict."
          primaryAction={<Button appearance="primary" onClick={loadSample}>Load sample project</Button>}
        />
      ) : (
        <Tabs id="status">
          <TabList>
            <Tab>Accepted ({by('accepted').length})</Tab>
            <Tab>Proposed ({by('proposed').length})</Tab>
            <Tab>History ({by('superseded').length + by('rejected').length})</Tab>
          </TabList>
          <TabPanel>{list(by('accepted'))}</TabPanel>
          <TabPanel>{list(by('proposed'))}</TabPanel>
          <TabPanel>{list([...by('superseded'), ...by('rejected')])}</TabPanel>
        </Tabs>
      )}

      <ModalTransition>
        {importing ? (
          <ImportModal
            onClose={() => setImporting(false)}
            onImported={(r) => {
              setImporting(false);
              const n = r.decisions.length;
              setNotice(n ? `Found ${n} decision${n === 1 ? '' : 's'} in ${r.from}. Review ${n === 1 ? 'it' : 'them'} on the Proposed tab.` : `No new decisions found in ${r.from}.`);
              refresh();
            }}
          />
        ) : null}
        {checking ? <CheckModal onClose={() => setChecking(false)} /> : null}
        {logging ? <DecisionModal onClose={() => setLogging(false)} onSaved={() => { setLogging(false); refresh(); }} /> : null}
        {editing ? <DecisionModal decision={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} /> : null}
        {deleting ? <DeleteModal decision={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); refresh(); }} /> : null}
      </ModalTransition>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
