import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hydrateCommunicationStoreFromClient,
  listCommunicationEvents,
  mapUnknownSenderToContact,
  matchSenderToContact,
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


test('contact mapping returns the owner-scoped communication events it updates', () => {
  const uid = 'communication-mapping-persistence-test-user';
  resetCommunicationIntelligenceStoreForTests(uid);
  const event = {
    id: 'event_mapping_001',
    ownerId: uid,
    dedupKey: 'mapping_dedup_001',
    receivedAt: new Date().toISOString(),
    senderName: 'Unknown Sender',
    senderPhone: '+923001234567',
    matchedContactId: null,
    matchedContactName: null,
    matchingConfidence: 0,
    mappingConfirmed: false,
    requiresConfirmation: true,
  };
  const contact = {
    id: 'contact_001',
    ownerId: uid,
    displayName: 'Saved Contact',
    contactType: 'personal' as const,
    phoneNumber: '+923001234567',
    approved: true,
    memoryEnabled: true,
    lastInteractionAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  hydrateCommunicationStoreFromClient({ uid, events: [event] });
  const outcome = mapUnknownSenderToContact({
    uid,
    senderName: 'Unknown Sender',
    senderPhone: '+923001234567',
    contactId: contact.id,
    contactName: contact.displayName,
    status: 'confirmed',
    contacts: [contact],
  });

  assert.equal(outcome.updatedEventsCount, 1);
  assert.equal(outcome.updatedEvents.length, 1);
  assert.equal(outcome.updatedEvents[0]?.matchedContactId, contact.id);
  assert.equal(outcome.updatedEvents[0]?.matchedContactName, contact.displayName);
  resetCommunicationIntelligenceStoreForTests(uid);
});

test('unapproved contacts cannot be matched, even through a saved sender mapping', () => {
  const uid = 'communication-unapproved-contact-test';
  const now = new Date().toISOString();
  const contact = {
    id: 'pending_contact_001',
    ownerId: uid,
    displayName: 'Pending Contact',
    contactType: 'personal' as const,
    phoneNumber: '+1 (202) 555-0198',
    approved: false,
    memoryEnabled: true,
    lastInteractionAt: null,
    createdAt: now,
    updatedAt: now,
  };
  const senderKey = 'ph_2025550198';
  const savedMapping = {
    id: 'mapping_pending_001',
    ownerId: uid,
    senderKey,
    senderName: 'Unknown Sender',
    phoneNumber: contact.phoneNumber,
    contactId: contact.id,
    status: 'confirmed' as const,
    createdAt: now,
    updatedAt: now,
  };

  const result = matchSenderToContact({
    uid,
    senderName: 'Unknown Sender',
    senderPhone: contact.phoneNumber,
    contacts: [contact],
    mappings: new Map([[senderKey, savedMapping]]),
  });

  assert.equal(result.matchedContactId, null);
  assert.equal(result.mappingConfirmed, false);
  assert.equal(result.matchingConfidence, 0);
});

test('unknown sender mapping rejects an unapproved contact', () => {
  const uid = 'communication-contact-approval-map-test';
  const now = new Date().toISOString();
  const contact = {
    id: 'unapproved_contact_001',
    ownerId: uid,
    displayName: 'Unapproved Contact',
    contactType: 'personal' as const,
    phoneNumber: '+923001234567',
    approved: false,
    memoryEnabled: true,
    lastInteractionAt: null,
    createdAt: now,
    updatedAt: now,
  };

  assert.throws(
    () => mapUnknownSenderToContact({
      uid,
      senderName: 'Unknown Sender',
      senderPhone: '+923001234567',
      contactId: contact.id,
      status: 'confirmed',
      contacts: [contact],
    }),
    (error: unknown) =>
      error instanceof Error &&
      (error as Error & { code?: string }).code === 'CONTACT_NOT_APPROVED',
  );
});
