import assert from 'node:assert/strict';
import test from 'node:test';
import type { ContactMemoryRecord, ContactRecord } from '../../src/types/system.ts';
import type { FunctionMemoryScope } from './functionRegistry.ts';
import { buildTrustedPersistedMemoryScope } from './validatedMemoryScope.ts';

const ownerId = 'verified_owner';
const approvedContact: ContactRecord & { id: string } = {
  id: 'contact_approved',
  ownerId,
  displayName: 'Approved Contact',
  contactType: 'personal',
  phoneNumber: '+923001234567',
  approved: true,
  memoryEnabled: true,
  lastInteractionAt: null,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-21T00:00:00.000Z',
};

const makeMemory = (
  overrides: Partial<ContactMemoryRecord & { id: string }> = {},
): ContactMemoryRecord & { id: string } => ({
  id: 'memory_approved',
  ownerId,
  contactId: approvedContact.id,
  category: 'communication_preferences',
  memoryTitle: 'Preferred language',
  memoryContent: 'Prefers Roman Urdu.',
  sourceEventIds: ['event_1'],
  confidence: 0.95,
  importance: 'medium',
  status: 'approved',
  userApproved: true,
  conflictWithMemoryId: null,
  expirationAt: null,
  lastUsedAt: null,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
  ...overrides,
});

const requestedScope: FunctionMemoryScope = {
  verifiedOwnerId: ownerId,
  contacts: [{
    ...approvedContact,
    id: 'client_forged_contact',
    displayName: 'Client Forged Contact',
    approved: true,
  }],
  memories: [makeMemory({
    id: 'client_forged_memory',
    memoryContent: 'Client supplied unverified memory.',
  })],
  timezone: 'Asia/Karachi',
};

test('persisted trust filtering replaces client hints and preserves the requested timezone', () => {
  const result = buildTrustedPersistedMemoryScope(
    requestedScope,
    ownerId,
    [approvedContact],
    [makeMemory()],
  );

  assert.equal(result.verifiedOwnerId, ownerId);
  assert.deepEqual(result.contacts.map((contact) => contact.id), [approvedContact.id]);
  assert.deepEqual(result.memories.map((memory) => memory.id), ['memory_approved']);
  assert.equal(result.timezone, 'Asia/Karachi');
  assert.notEqual(result.contacts[0]?.id, 'client_forged_contact');
  assert.notEqual(result.memories[0]?.id, 'client_forged_memory');
});

test('persisted filtering excludes foreign or unapproved contacts and all memories linked to them', () => {
  const foreignContact = {
    ...approvedContact,
    id: 'contact_foreign',
    ownerId: 'another_owner',
  };
  const unapprovedContact = {
    ...approvedContact,
    id: 'contact_unapproved',
    approved: false,
  };
  const result = buildTrustedPersistedMemoryScope(
    requestedScope,
    ownerId,
    [approvedContact, foreignContact, unapprovedContact],
    [
      makeMemory(),
      makeMemory({ id: 'memory_foreign', ownerId: 'another_owner' }),
      makeMemory({ id: 'memory_unapproved_contact', contactId: unapprovedContact.id }),
    ],
  );

  assert.deepEqual(result.contacts.map((contact) => contact.id), [approvedContact.id]);
  assert.deepEqual(result.memories.map((memory) => memory.id), ['memory_approved']);
});

test('persisted filtering requires approved, user-approved memory and active contact consent', () => {
  const consentDisabled = { ...approvedContact, id: 'contact_consent_disabled', memoryEnabled: false };
  const result = buildTrustedPersistedMemoryScope(
    requestedScope,
    ownerId,
    [approvedContact, consentDisabled],
    [
      makeMemory(),
      makeMemory({ id: 'memory_proposed', status: 'proposed' }),
      makeMemory({ id: 'memory_not_user_approved', userApproved: false }),
      makeMemory({ id: 'memory_disabled_contact', contactId: consentDisabled.id }),
    ],
  );

  assert.deepEqual(result.memories.map((memory) => memory.id), ['memory_approved']);
});


import { isEligibleForMemoryExtraction } from './validatedMemoryScope.ts';

test('memory extraction requires the exact persisted contact, verified owner, approval and consent', () => {
  assert.equal(isEligibleForMemoryExtraction(approvedContact, ownerId, approvedContact.id), true);
  assert.equal(isEligibleForMemoryExtraction({ ...approvedContact, approved: false }, ownerId, approvedContact.id), false);
  assert.equal(isEligibleForMemoryExtraction({ ...approvedContact, memoryEnabled: false }, ownerId, approvedContact.id), false);
  assert.equal(isEligibleForMemoryExtraction({ ...approvedContact, ownerId: 'another_owner' }, ownerId, approvedContact.id), false);
  assert.equal(isEligibleForMemoryExtraction(approvedContact, ownerId, 'different_contact'), false);
});


test('legacy contacts with missing approval or memory consent fail closed', () => {
  const missingApproval = { ...approvedContact, id: 'contact_missing_approval' } as ContactRecord & { id: string };
  delete (missingApproval as Partial<ContactRecord>).approved;
  const missingConsent = { ...approvedContact, id: 'contact_missing_consent' } as ContactRecord & { id: string };
  delete (missingConsent as Partial<ContactRecord>).memoryEnabled;

  assert.equal(isEligibleForMemoryExtraction(missingApproval, ownerId, missingApproval.id), false);
  assert.equal(isEligibleForMemoryExtraction(missingConsent, ownerId, missingConsent.id), false);

  const result = buildTrustedPersistedMemoryScope(
    requestedScope,
    ownerId,
    [missingApproval, missingConsent],
    [
      makeMemory({ id: 'memory_missing_approval', contactId: missingApproval.id }),
      makeMemory({ id: 'memory_missing_consent', contactId: missingConsent.id }),
    ],
  );

  assert.deepEqual(result.contacts, []);
  assert.deepEqual(result.memories, []);
});


import { normalizeIncomingContactConsent } from './validatedMemoryScope.ts';

test('incoming contact consent normalization requires explicit boolean true', () => {
  assert.deepEqual(normalizeIncomingContactConsent({}), {
    approved: false,
    memoryEnabled: false,
  });
  assert.deepEqual(normalizeIncomingContactConsent({ approved: true }), {
    approved: true,
    memoryEnabled: false,
  });
  assert.deepEqual(normalizeIncomingContactConsent({ memoryEnabled: true }), {
    approved: false,
    memoryEnabled: true,
  });
  assert.deepEqual(normalizeIncomingContactConsent({ approved: 'true', memoryEnabled: 1 }), {
    approved: false,
    memoryEnabled: false,
  });
  assert.deepEqual(normalizeIncomingContactConsent({ approved: true, memoryEnabled: true }), {
    approved: true,
    memoryEnabled: true,
  });
});


test('revoking contact memory consent removes all previously approved memories from AI context', () => {
  const revokedContact = {
    ...approvedContact,
    id: 'contact_consent_revoked',
    memoryEnabled: false,
  };
  const previouslyApprovedMemory = makeMemory({
    id: 'memory_approved_before_revocation',
    contactId: revokedContact.id,
    status: 'approved',
    userApproved: true,
    memoryContent: 'Previously saved preference that must no longer enter AI context.',
  });

  const result = buildTrustedPersistedMemoryScope(
    requestedScope,
    ownerId,
    [revokedContact],
    [previouslyApprovedMemory],
  );

  assert.deepEqual(result.contacts, []);
  assert.deepEqual(result.memories, []);
  assert.equal(
    result.memories.some((memory) => memory.id === previouslyApprovedMemory.id),
    false,
  );
});
