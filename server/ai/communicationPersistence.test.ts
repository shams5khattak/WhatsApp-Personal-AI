import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applySmartReplyAction,
  createApprovalDraftFromAutomation,
  hydrateCommunicationStoreFromClient,
  listCommunicationEvents,
  mapUnknownSenderToContact,
  matchSenderToContact,
  replaceCommunicationStoreFromClient,
  resetCommunicationIntelligenceStoreForTests,
  updateCommunicationEventStatus,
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

test('manual event updates cannot forge a confirmed response', () => {
  const uid = 'communication-manual-response-status-test';
  resetCommunicationIntelligenceStoreForTests(uid);
  const event = {
    id: 'event_manual_response_001',
    ownerId: uid,
    dedupKey: 'manual_response_dedup_001',
    receivedAt: new Date().toISOString(),
    responseStatus: 'needs_response',
  };

  hydrateCommunicationStoreFromClient({ uid, events: [event] });

  assert.throws(
    () => updateCommunicationEventStatus({
      uid,
      eventId: event.id,
      responseStatus: 'responded',
    }),
    (error: unknown) =>
      error instanceof Error &&
      (error as Error & { code?: string }).code === 'RESPONDED_REQUIRES_APPROVED_REPLY_DISPATCH' &&
      (error as Error & { statusCode?: number }).statusCode === 409,
  );
  assert.equal(listCommunicationEvents({ uid }).events[0]?.responseStatus, 'needs_response');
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


function createTestApprovalDraft(uid: string, eventId: string) {
  const event = {
    id: eventId,
    ownerId: uid,
    senderName: 'Saved Contact',
    matchedContactId: null,
    matchedContactName: null,
  } as NonNullable<Parameters<typeof createApprovalDraftFromAutomation>[0]['event']>;
  const draft = createApprovalDraftFromAutomation({
    uid,
    event,
    draftText: 'I will call you shortly.',
  });
  assert.ok(draft);
  return draft;
}

test('smart reply dispatch is blocked until explicit approval is persisted', () => {
  const uid = 'communication-reply-approval-test';
  resetCommunicationIntelligenceStoreForTests(uid);
  const draft = createTestApprovalDraft(uid, 'event_reply_approval');

  assert.throws(
    () => applySmartReplyAction({ uid, draftId: draft.id, action: 'sent_remote_input' }),
    (error: unknown) =>
      error instanceof Error &&
      (error as Error & { code?: string }).code === 'DRAFT_APPROVAL_REQUIRED',
  );
  assert.throws(
    () => applySmartReplyAction({ uid, draftId: draft.id, action: 'opened_intent' }),
    (error: unknown) =>
      error instanceof Error &&
      (error as Error & { code?: string }).code === 'DRAFT_APPROVAL_REQUIRED',
  );

  const approved = applySmartReplyAction({
    uid,
    draftId: draft.id,
    action: 'approve',
    editedText: 'I will call you in ten minutes.',
  });
  assert.equal(approved.draft.status, 'approved');
  assert.equal(approved.draft.draftText, 'I will call you in ten minutes.');

  const dispatched = applySmartReplyAction({
    uid,
    draftId: draft.id,
    action: 'sent_remote_input',
  });
  assert.equal(dispatched.draft.status, 'sent_remote_input');

  assert.throws(
    () => applySmartReplyAction({ uid, draftId: draft.id, action: 'save' }),
    (error: unknown) =>
      error instanceof Error &&
      (error as Error & { code?: string }).code === 'DRAFT_TERMINAL_STATE',
  );
  resetCommunicationIntelligenceStoreForTests(uid);
});


test('opening WhatsApp does not count as sent, but later RemoteInput dispatch confirms the reply', () => {
  const uid = 'communication-opened-then-sent-test';
  resetCommunicationIntelligenceStoreForTests(uid);
  const eventId = 'event_opened_then_sent';
  hydrateCommunicationStoreFromClient({
    uid,
    events: [{
      id: eventId,
      ownerId: uid,
      dedupKey: 'opened_then_sent_dedup',
      receivedAt: new Date().toISOString(),
      responseStatus: 'needs_response',
    }],
  });
  const draft = createTestApprovalDraft(uid, eventId);

  applySmartReplyAction({ uid, draftId: draft.id, action: 'approve' });
  const opened = applySmartReplyAction({ uid, draftId: draft.id, action: 'opened_intent' });
  assert.equal(opened.draft.status, 'opened_intent');
  assert.notEqual(opened.event?.responseStatus, 'responded');

  const sent = applySmartReplyAction({ uid, draftId: draft.id, action: 'sent_remote_input' });
  assert.equal(sent.draft.status, 'sent_remote_input');
  assert.equal(sent.event?.responseStatus, 'responded');

  assert.throws(
    () => applySmartReplyAction({ uid, draftId: draft.id, action: 'save' }),
    (error: unknown) =>
      error instanceof Error &&
      (error as Error & { code?: string }).code === 'DRAFT_TERMINAL_STATE',
  );
  resetCommunicationIntelligenceStoreForTests(uid);
});

test('rejected smart replies stay unanswered and cannot later be approved or dispatched', () => {
  const uid = 'communication-rejected-reply-test';
  const eventId = 'event_rejected_reply';
  resetCommunicationIntelligenceStoreForTests(uid);
  hydrateCommunicationStoreFromClient({
    uid,
    events: [{
      id: eventId,
      ownerId: uid,
      dedupKey: 'rejected_reply_dedup',
      receivedAt: new Date().toISOString(),
      responseStatus: 'needs_response',
    }],
  });
  const draft = createTestApprovalDraft(uid, eventId);
  const rejected = applySmartReplyAction({ uid, draftId: draft.id, action: 'reject' });

  assert.equal(rejected.draft.status, 'rejected');
  assert.equal(rejected.event?.responseStatus, 'needs_response');
  for (const action of ['approve', 'opened_intent', 'sent_remote_input'] as const) {
    assert.throws(
      () => applySmartReplyAction({ uid, draftId: draft.id, action }),
      (error: unknown) =>
        error instanceof Error &&
        (error as Error & { code?: string }).code === 'DRAFT_TERMINAL_STATE',
    );
  }
  resetCommunicationIntelligenceStoreForTests(uid);
});

test('smart reply drafts cannot be approved or dispatched by another user', () => {
  const ownerUid = 'communication-reply-owner-test';
  const otherUid = 'communication-reply-other-user';
  resetCommunicationIntelligenceStoreForTests(ownerUid);
  resetCommunicationIntelligenceStoreForTests(otherUid);
  const draft = createTestApprovalDraft(ownerUid, 'event_reply_owner');

  assert.throws(
    () => applySmartReplyAction({ uid: otherUid, draftId: draft.id, action: 'approve' }),
    (error: unknown) =>
      error instanceof Error &&
      (error as Error & { code?: string }).code === 'DRAFT_NOT_FOUND',
  );
  assert.equal(
    applySmartReplyAction({ uid: ownerUid, draftId: draft.id, action: 'approve' }).draft.status,
    'approved',
  );
  resetCommunicationIntelligenceStoreForTests(ownerUid);
  resetCommunicationIntelligenceStoreForTests(otherUid);
});


test('ignored sender mappings stay unknown and cannot be auto-matched by an approved phone contact', () => {
  const uid = 'communication-ignored-sender-test';
  const now = new Date().toISOString();
  const contact = {
    id: 'approved_contact_ignored_test',
    ownerId: uid,
    displayName: 'Approved Contact',
    contactType: 'personal' as const,
    phoneNumber: '+923001234567',
    approved: true,
    memoryEnabled: true,
    lastInteractionAt: null,
    createdAt: now,
    updatedAt: now,
  };
  const event = {
    id: 'event_ignored_sender_001',
    ownerId: uid,
    dedupKey: 'ignored_sender_dedup_001',
    receivedAt: now,
    senderName: 'Unwanted Sender',
    senderPhone: '+923001234567',
    matchedContactId: contact.id,
    matchedContactName: contact.displayName,
    matchingConfidence: 0.96,
    mappingConfirmed: false,
    requiresConfirmation: true,
  };

  resetCommunicationIntelligenceStoreForTests(uid);
  hydrateCommunicationStoreFromClient({ uid, events: [event] });

  const ignored = mapUnknownSenderToContact({
    uid,
    senderName: event.senderName,
    senderPhone: event.senderPhone,
    status: 'ignored',
    contacts: [contact],
  });
  assert.equal(ignored.mapping.status, 'ignored');
  assert.equal(ignored.mapping.contactId, null);
  assert.equal(ignored.updatedEventsCount, 1);
  assert.equal(ignored.updatedEvents[0]?.matchedContactId, null);
  assert.equal(ignored.updatedEvents[0]?.matchedContactName, null);
  assert.equal(ignored.updatedEvents[0]?.requiresConfirmation, false);

  const senderKey = ignored.mapping.senderKey;
  const match = matchSenderToContact({
    uid,
    senderName: event.senderName,
    senderPhone: event.senderPhone,
    contacts: [contact],
    mappings: new Map([[senderKey, ignored.mapping]]),
  });
  assert.equal(match.matchedContactId, null);
  assert.equal(match.mappingConfirmed, true);
  assert.equal(match.matchingConfidence, 0);
  resetCommunicationIntelligenceStoreForTests(uid);
});

test('contact mapping cannot update another owner event with a colliding sender key', () => {
  const uid = 'communication-mapping-owner-isolation-test';
  const otherUid = 'communication-mapping-foreign-owner-test';
  const now = new Date().toISOString();
  const contact = {
    id: 'owner_contact_001',
    ownerId: uid,
    displayName: 'Owner Contact',
    contactType: 'personal' as const,
    phoneNumber: '+923001234567',
    approved: true,
    memoryEnabled: true,
    lastInteractionAt: null,
    createdAt: now,
    updatedAt: now,
  };
  resetCommunicationIntelligenceStoreForTests(uid);
  hydrateCommunicationStoreFromClient({
    uid,
    events: [{
      id: 'owner_event_001',
      ownerId: uid,
      dedupKey: 'owner_dedup_001',
      receivedAt: now,
      senderName: 'Shared Sender',
      senderPhone: '+923001234567',
      matchedContactId: null,
      matchedContactName: null,
    }],
  });
  resetCommunicationIntelligenceStoreForTests(otherUid);
  hydrateCommunicationStoreFromClient({
    uid: otherUid,
    events: [{
      id: 'foreign_event_001',
      ownerId: otherUid,
      dedupKey: 'foreign_dedup_001',
      receivedAt: now,
      senderName: 'Shared Sender',
      senderPhone: '+923001234567',
      matchedContactId: null,
      matchedContactName: null,
    }],
  });

  const outcome = mapUnknownSenderToContact({
    uid,
    senderName: 'Shared Sender',
    senderPhone: '+923001234567',
    contactId: contact.id,
    status: 'confirmed',
    contacts: [contact],
  });
  assert.equal(outcome.updatedEventsCount, 1);
  assert.equal(outcome.updatedEvents[0]?.ownerId, uid);
  assert.equal(listCommunicationEvents({ uid: otherUid }).events[0]?.matchedContactId, null);
  resetCommunicationIntelligenceStoreForTests(uid);
  resetCommunicationIntelligenceStoreForTests(otherUid);
});

test('rejected smart replies are terminal and cannot be dispatched later', () => {
  const uid = 'communication-reply-rejection-test';
  resetCommunicationIntelligenceStoreForTests(uid);
  const draft = createTestApprovalDraft(uid, 'event_reply_rejection');

  const rejected = applySmartReplyAction({
    uid,
    draftId: draft.id,
    action: 'reject',
  });
  assert.equal(rejected.draft.status, 'rejected');

  for (const action of ['approve', 'sent_remote_input', 'opened_intent'] as const) {
    assert.throws(
      () => applySmartReplyAction({ uid, draftId: draft.id, action }),
      (error: unknown) =>
        error instanceof Error &&
        (error as Error & { code?: string }).code === 'DRAFT_TERMINAL_STATE',
    );
  }
  assert.equal(listCommunicationEvents({ uid }).drafts[0]?.status, 'rejected');
  resetCommunicationIntelligenceStoreForTests(uid);
});

test('opening WhatsApp after approval is not recorded as a sent response', () => {
  const uid = 'communication-opened-not-sent-test';
  resetCommunicationIntelligenceStoreForTests(uid);
  const eventId = 'event_opened_not_sent';
  const event = {
    id: eventId,
    ownerId: uid,
    dedupKey: 'opened_not_sent_dedup',
    receivedAt: new Date().toISOString(),
    responseStatus: 'needs_response',
  };
  hydrateCommunicationStoreFromClient({ uid, events: [event] });
  const draft = createTestApprovalDraft(uid, eventId);

  applySmartReplyAction({ uid, draftId: draft.id, action: 'approve' });
  const opened = applySmartReplyAction({ uid, draftId: draft.id, action: 'opened_intent' });

  assert.equal(opened.draft.status, 'opened_intent');
  assert.equal(opened.event?.responseStatus, 'draft_prepared');
  assert.notEqual(opened.event?.responseStatus, 'responded');
  resetCommunicationIntelligenceStoreForTests(uid);
});

test('revoked contacts cannot be resolved through a previously confirmed sender mapping', () => {
  const uid = 'communication-revoked-contact-mapping-test';
  const now = new Date().toISOString();
  const approvedContact = {
    id: 'revoked_contact_001',
    ownerId: uid,
    displayName: 'Previously Approved Contact',
    contactType: 'personal' as const,
    phoneNumber: '+923001234567',
    approved: true,
    memoryEnabled: true,
    lastInteractionAt: null,
    createdAt: now,
    updatedAt: now,
  };
  const senderKey = 'ph_923001234567';
  const mapping = {
    id: 'mapping_revoked_contact_001',
    ownerId: uid,
    senderKey,
    senderName: 'Unknown Sender',
    phoneNumber: approvedContact.phoneNumber,
    contactId: approvedContact.id,
    status: 'confirmed' as const,
    createdAt: now,
    updatedAt: now,
  };
  const revokedContact = { ...approvedContact, approved: false };

  const result = matchSenderToContact({
    uid,
    senderName: 'Unknown Sender',
    senderPhone: approvedContact.phoneNumber,
    contacts: [revokedContact],
    mappings: new Map([[senderKey, mapping]]),
  });

  assert.equal(result.matchedContactId, null);
  assert.equal(result.matchedContactName, null);
  assert.equal(result.mappingConfirmed, false);
  assert.equal(result.matchingConfidence, 0);
  resetCommunicationIntelligenceStoreForTests(uid);
});
