import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hydrateCommunicationStoreFromClient,
  listCommunicationEvents,
  replaceCommunicationStoreFromClient,
  resetCommunicationIntelligenceStoreForTests,
} from './communicationIntelligenceService.ts';

test('replacing a communication snapshot removes stale events', () => {
  const uid = 'communication-persistence-test-user';
  resetCommunicationIntelligenceStoreForTests(uid);

  hydrateCommunicationStoreFromClient({
    uid,
    events: [{
      id: 'old_event',
      ownerId: uid,
      dedupKey: 'old_dedup',
      receivedAt: new Date().toISOString(),
    }],
  });

  replaceCommunicationStoreFromClient({
    uid,
    events: [],
    drafts: [],
    suggestions: [],
    mappings: [],
  });

  const result = listCommunicationEvents({ uid });
  assert.equal(result.events.length, 0);
  resetCommunicationIntelligenceStoreForTests(uid);
});

test('communication snapshot restores owner-scoped generated summaries', () => {
  const uid = 'communication-summary-persistence-test-user';
  resetCommunicationIntelligenceStoreForTests(uid);
  const summary = {
    id: 'summary_001',
    ownerId: uid,
    scope: 'all',
    contactId: null,
    contactName: null,
    timePeriodLabel: '2026-12-19',
    coverageDisclosure: 'Based on captured notifications only.',
    summaryText: 'One captured update.',
    eventCount: 1,
    sourceEventIds: ['event_001'],
    language: 'English',
    createdAt: new Date().toISOString(),
  };

  replaceCommunicationStoreFromClient({
    uid,
    events: [],
    drafts: [],
    suggestions: [],
    mappings: [],
    summaries: [summary, { ...summary, id: 'foreign_summary', ownerId: 'another-user' }],
  });

  const result = listCommunicationEvents({ uid });
  assert.equal(result.summaries.length, 1);
  assert.equal(result.summaries[0]?.id, 'summary_001');
  resetCommunicationIntelligenceStoreForTests(uid);
});
