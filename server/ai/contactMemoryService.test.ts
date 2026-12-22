import assert from 'node:assert/strict';
import test from 'node:test';
import type { ContactMemoryRecord, ContactRecord } from '../../src/types/system.ts';
import type { QuotaTracker } from './assistantEngine.ts';
import { extractMemoryCandidates, retrieveContactContextForQuery } from './contactMemoryService.ts';

const revokedContact: ContactRecord = {
  id: 'contact_revoked_1',
  ownerId: 'owner_memory_test',
  displayName: 'Ali Khan',
  contactType: 'personal',
  phoneNumber: '+923001234567',
  approved: false,
  memoryEnabled: true,
  lastInteractionAt: null,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-21T00:00:00.000Z',
};

const savedMemory: ContactMemoryRecord = {
  id: 'memory_revoked_1',
  ownerId: revokedContact.ownerId,
  contactId: revokedContact.id,
  category: 'communication_preferences',
  memoryTitle: 'Preferred language',
  memoryContent: 'Prefers Roman Urdu for casual replies.',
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
};

test('revoked contact memory is not retrieved even when memoryEnabled remains true', () => {
  const result = retrieveContactContextForQuery({
    query: 'Ali Khan ki language preference kya hai?',
    verifiedOwnerId: revokedContact.ownerId,
    contacts: [revokedContact],
    memories: [savedMemory],
    detectedLanguage: 'Roman Urdu',
  });

  assert.equal(result.meta.status, 'disabled');
  assert.equal(result.meta.memoriesUsedCount, 0);
  assert.deepEqual(result.meta.usedMemoryIds, []);
  assert.equal(result.systemPromptBlock, null);
  assert.deepEqual(result.matchedMemories, []);
});

test('revoked contact cannot trigger new AI memory extraction', async () => {
  let quotaConsumed = false;
  const quotaTracker = {
    getSnapshot: () => ({ requestsUsedToday: 0, dailyRequestLimit: 20 }),
    consumeQuota: () => {
      quotaConsumed = true;
      return { allowed: true };
    },
  } as unknown as QuotaTracker;

  const result = await extractMemoryCandidates({
    contact: revokedContact,
    verifiedOwnerId: revokedContact.ownerId,
    events: [{ id: 'event_1', role: 'user', text: 'Ali prefers Roman Urdu.' }],
    existingMemories: [savedMemory],
    autoApproveOrdinary: true,
    quotaTracker,
  });

  assert.equal(result.model, 'memory-disabled');
  assert.equal(result.candidates.length, 0);
  assert.equal(quotaConsumed, false);
});


test('memory-disabled contact cannot retrieve previously saved approved memories', () => {
  const consentDisabledContact: ContactRecord = {
    ...revokedContact,
    approved: true,
    memoryEnabled: false,
  };
  const existingMemory: ContactMemoryRecord = {
    ...savedMemory,
    contactId: consentDisabledContact.id,
    ownerId: consentDisabledContact.ownerId,
  };

  const result = retrieveContactContextForQuery({
    query: 'Ali Khan ki language preference kya hai?',
    verifiedOwnerId: consentDisabledContact.ownerId,
    contacts: [consentDisabledContact],
    memories: [existingMemory],
    detectedLanguage: 'Roman Urdu',
  });

  assert.equal(result.meta.status, 'disabled');
  assert.equal(result.meta.memoriesUsedCount, 0);
  assert.deepEqual(result.meta.usedMemoryIds, []);
  assert.equal(result.systemPromptBlock, null);
  assert.deepEqual(result.matchedMemories, []);
});
