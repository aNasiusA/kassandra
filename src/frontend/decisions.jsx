import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, EmptyState, Form, FormFooter, FormSection, Heading, Inline, Label, Lozenge, Modal, ModalBody, ModalFooter,
  ModalHeader, ModalTitle, ModalTransition, SectionMessage, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Text, TextArea,
  Textfield, useForm, xcss, useProductContext, RequiredAsterisk, ErrorMessage,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const row = xcss({ padding: 'space.150', borderBottomColor: 'color.border', borderBottomWidth: 'border.width', borderBottomStyle: 'solid' });
const STATUS_LOZENGE = { accepted: 'success', proposed: 'inprogress', superseded: 'moved', rejected: 'removed' };

function LogDecisionModal({ onClose, onSaved }) {
  const { handleSubmit, register, getFieldId, formState } = useForm();
  const save = async (v) => {
    const d = await invoke('saveDecision', { ...v, keywords: (v.keywords || '').split(','), status: 'accepted' });
    onSaved(d);
  };
  return (
    <Modal onClose={onClose}>
      <Form onSubmit={handleSubmit(save)}>
        <ModalHeader><ModalTitle>Log a decision</ModalTitle></ModalHeader>
        <ModalBody>
          <FormSection>
            <Label labelFor={getFieldId('title')}>Title <RequiredAsterisk /></Label>
            <Textfield {...register('title', { required: true })} placeholder="Use Auth0 for all customer login" />
            {formState.errors.title ? <ErrorMessage>Give it a short title.</ErrorMessage> : null}
            <Label labelFor={getFieldId('statement')}>What was decided <RequiredAsterisk /></Label>
            <TextArea {...register('statement', { required: true })} />
            <Label labelFor={getFieldId('rationale')}>Why</Label>
            <TextArea {...register('rationale')} placeholder="The reasoning future teammates will need" />
            <Label labelFor={getFieldId('keywords')}>Keywords (comma separated)</Label>
            <Textfield {...register('keywords')} placeholder="auth, login, sso" />
          </FormSection>
        </ModalBody>
        <ModalFooter>
          <Button appearance="subtle" onClick={onClose}>Cancel</Button>
          <Button appearance="primary" type="submit">Save as accepted</Button>
        </ModalFooter>
      </Form>
    </Modal>
  );
}

function DecisionRow({ d, all, onStatus }) {
  const replaces = d.supersedes && all.find((x) => x.id === d.supersedes);
  return (
    <Box xcss={row}>
      <Stack space="space.075">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={STATUS_LOZENGE[d.status]}>{d.status}</Lozenge>
          <Text weight="semibold">{d.title}</Text>
        </Inline>
        <Text>{d.statement}</Text>
        {d.rationale ? <Text color="color.text.subtle">Why: {d.rationale}</Text> : null}
        {replaces ? <Text size="small">Replaces: {replaces.title}</Text> : null}
        <Inline space="space.100" alignBlock="center">
          <Text size="small" color="color.text.subtlest">
            {d.source?.type === 'jira' ? `From ${d.source.ref}` : d.source?.type === 'sample' ? 'Sample' : 'Logged manually'}
            {d.decidedAt ? ` · decided ${d.decidedAt.slice(0, 10)}` : ''}
          </Text>
          {d.status === 'proposed' ? (
            <>
              <Button spacing="compact" appearance="primary" onClick={() => onStatus(d.id, 'accepted')}>Accept</Button>
              <Button spacing="compact" appearance="subtle" onClick={() => onStatus(d.id, 'rejected')}>Reject</Button>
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

  const onStatus = async (id, status) => { await invoke('setStatus', { id, status }); refresh(); };
  const loadSample = async () => {
    setLoadingSample(true);
    try {
      const r = await invoke('loadSample', { projectKey });
      setNotice(`Loaded ${r.decisions} sample decisions${r.issues.length ? ` and created ${r.issues.join(', ')}. Open ${r.issues[0]} to see Kassandra catch it.` : '.'}`);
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
  const list = (items) => items.length ? items.map((d) => <DecisionRow key={d.id} d={d} all={decisions} onStatus={onStatus} />) : <Text color="color.text.subtlest">Nothing here.</Text>;

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Heading size="medium">Team decisions</Heading>
        <Inline space="space.100">
          <Button onClick={loadSample} isDisabled={loadingSample}>{loadingSample ? 'Loading…' : 'Load sample project'}</Button>
          <Button appearance="primary" onClick={() => setLogging(true)}>Log decision</Button>
        </Inline>
      </Inline>
      {notice ? <SectionMessage appearance="information"><Text>{notice}</Text></SectionMessage> : null}

      {!decisions.length ? (
        <EmptyState
          header="No decisions yet"
          description="Log the decisions your team has made, or load a sample project to see Kassandra catch a conflict."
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
        {logging ? <LogDecisionModal onClose={() => setLogging(false)} onSaved={() => { setLogging(false); refresh(); }} /> : null}
      </ModalTransition>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
