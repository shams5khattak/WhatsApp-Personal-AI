import type { ContactMemoryRecord, ContactRecord } from '../../src/types/system.ts';
import type { FunctionMemoryScope } from './functionRegistry.ts';

/**
 * Replaces client-supplied contact/memory hints with persisted records that
 * still satisfy the account's explicit trust and memory-consent requirements.
 */
export function buildTrustedPersistedMemoryScope(
  requestedScope: FunctionMemoryScope,
  verifiedUid: string,
  persistedContacts: Array<ContactRecord & { id: string }>,
  persistedMemories: Array<ContactMemoryRecord & { id: string }>,
): FunctionMemoryScope {
  const trustedContacts = persistedContacts.filter(
    (contact) =>
      contact.ownerId === verifiedUid &&
      contact.approved === true &&
      contact.memoryEnabled === true,
  );
  const trustedContactsById = new Map(trustedContacts.map((contact) => [contact.id, contact]));
  const trustedMemories = persistedMemories.filter(
    (memory) =>
      memory.ownerId === verifiedUid &&
      memory.status === 'approved' &&
      memory.userApproved === true &&
      trustedContactsById.get(memory.contactId)?.memoryEnabled === true,
  );

  return {
    ...requestedScope,
    verifiedOwnerId: verifiedUid,
    contacts: trustedContacts,
    memories: trustedMemories,
  };
}


/** A contact may enter memory extraction only with persisted owner trust and consent. */
export function isEligibleForMemoryExtraction(
  contact: ContactRecord & { id: string },
  verifiedUid: string,
  requestedContactId: string,
): boolean {
  return contact.id === requestedContactId &&
    contact.ownerId === verifiedUid &&
    contact.approved === true &&
    contact.memoryEnabled === true;
}

/** Missing or malformed trust flags must never imply user approval or memory consent. */
export function normalizeIncomingContactConsent(raw: Record<string, unknown>): {
  approved: boolean;
  memoryEnabled: boolean;
} {
  return {
    approved: raw.approved === true,
    memoryEnabled: raw.memoryEnabled === true,
  };
}
