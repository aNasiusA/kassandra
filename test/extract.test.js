import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseExtraction, buildExtractPrompt, looksLikeMeetingNotes, extractDecisions } from '../src/lib/extract.js';
import { pageIdFrom } from '../src/lib/confluence.js';

const reply = (decisions) => `Here you go:\n${JSON.stringify({ decisions })}`;

test('parseExtraction keeps confident decisions and cleans them up', () => {
  const out = parseExtraction(reply([
    { title: ' Use Kafka ', statement: 'Events go through Kafka.', keywords: 'Kafka, Events', confidence: 0.8, quote: 'we use Kafka' },
    { title: 'Guess', statement: 'Maybe.', confidence: 0.2 },
    { title: '', statement: 'No title', confidence: 1 },
  ]));
  assert.deepEqual(out, [{ title: 'Use Kafka', statement: 'Events go through Kafka.', rationale: '', keywords: ['kafka', 'events'], quote: 'we use Kafka', confidence: 0.8 }]);
});

test('parseExtraction drops existing titles and repeats, ignoring case and punctuation', () => {
  const out = parseExtraction(reply([
    { title: 'Use Aegis ID for login.', statement: 's', confidence: 1 },
    { title: 'Kafka', statement: 's', confidence: 1 },
    { title: 'KAFKA!', statement: 's', confidence: 1 },
  ]), ['use aegis id for login']);
  assert.deepEqual(out.map((d) => d.title), ['Kafka']);
});

test('parseExtraction returns null for an unreadable reply', () => {
  assert.equal(parseExtraction('sorry'), null);
  assert.equal(parseExtraction('{"decisions": "none"}'), null);
});

test('extractDecisions errors instead of silently finding nothing', async () => {
  await assert.rejects(extractDecisions('notes', [], async () => 'not json'), /could not be read/);
});

test('the prompt lists existing decisions and truncates long notes', () => {
  const p = buildExtractPrompt('x'.repeat(20000), ['Use Aegis ID'], { title: 'Sync' });
  assert.match(p, /- Use Aegis ID/);
  assert.match(p, /Title: Sync/);
  assert.ok(p.length < 12200);
});

test('looksLikeMeetingNotes needs a notes-like title and decision words', () => {
  assert.ok(looksLikeMeetingNotes('2026-12-01 Architecture meeting', 'We agreed to drop GraphQL.'));
  assert.ok(!looksLikeMeetingNotes('Onboarding guide', 'We agreed to drop GraphQL.'));
  assert.ok(!looksLikeMeetingNotes('Standup notes', 'All on track.'));
});

test('pageIdFrom reads Confluence links and bare ids', () => {
  assert.equal(pageIdFrom('https://x.atlassian.net/wiki/spaces/ENG/pages/123456/Sync+notes'), '123456');
  assert.equal(pageIdFrom('https://x.atlassian.net/wiki/pages/viewpage.action?pageId=987'), '987');
  assert.equal(pageIdFrom('42'), '42');
  assert.equal(pageIdFrom('we agreed on Kafka'), null);
});

test('looksLikeNotesTitle filters search results before any page is read', async () => {
  const { looksLikeNotesTitle } = await import('../src/lib/extract.js');
  assert.ok(looksLikeNotesTitle('Q1 planning'));
  assert.ok(!looksLikeNotesTitle('API reference'));
});
