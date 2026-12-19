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
