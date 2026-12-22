import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';

const projectId = 'demo-whatsapp-personal-ai';
let testEnv;

const eventData = (ownerId, responseStatus = 'needs_response') => ({
  ownerId,
  sourceNotificationId: 'notification_001',
  dedupKey: 'dedup_001',
  packageName: 'com.whatsapp',
  eventType: 'message',
  senderName: 'Ali',
  messageText: 'Please call me back.',
  isGroup: false,
  matchingConfidence: 0.9,
  mappingConfirmed: false,
  priority: 'normal',
  priorityReason: 'Normal incoming message',
  priorityConfidence: 0.8,
  requiresConfirmation: true,
  analysisStatus: 'processed',
  summary: 'Ali requested a call back.',
  detectedIntents: ['call_back'],
  deadlines: [],
  commitments: [],
  responseRequired: true,
  responseStatus,
  remoteInputAvailable: true,
  receivedAt: '2026-12-20T12:00:00.000Z',
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp()
});

const draftData = (ownerId, status = 'waiting_approval') => ({
  ownerId,
  communicationEventId: 'event_001',
  recipientName: 'Ali',
  tone: 'polite',
  language: 'Roman Urdu',
  draftText: 'Theek hai, main aap ko call karta hoon.',
  status,
  userEdited: false,
  sourceEventIds: ['event_001'],
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp()
});

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules: fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8') }
  });
});

after(async () => {
  await testEnv?.cleanup();
});

test('actual Firestore rules reject client-created active Android devices without server pairing', async () => {
  const db = testEnv.authenticatedContext('userA', { email_verified: true }).firestore();
  await assertFails(setDoc(doc(db, 'devices/android_forged_1'), {
    ownerId: 'userA',
    deviceName: 'Forged Android',
    platform: 'android',
    status: 'active',
    lastSeenAt: serverTimestamp(),
    createdAt: serverTimestamp()
  }));
});

test('actual Firestore rules allow an owner to create a valid communication event', async () => {
  const db = testEnv.authenticatedContext('userA', { email_verified: true }).firestore();
  await assertSucceeds(setDoc(doc(db, 'communicationEvents/event_001'), eventData('userA')));
});

test('actual Firestore rules reject a client-created event already marked responded', async () => {
  const db = testEnv.authenticatedContext('userA', { email_verified: true }).firestore();
  await assertFails(setDoc(
    doc(db, 'communicationEvents/event_forged_response'),
    eventData('userA', 'responded')
  ));
});

test('actual Firestore rules reject a client changing an event to responded', async () => {
  const db = testEnv.authenticatedContext('userA', { email_verified: true }).firestore();
  await assertFails(updateDoc(doc(db, 'communicationEvents/event_001'), {
    responseStatus: 'responded',
    updatedAt: serverTimestamp()
  }));
});

test('actual Firestore rules reject client-forged smart-reply approval and dispatch states', async () => {
  const db = testEnv.authenticatedContext('userA', { email_verified: true }).firestore();
  for (const status of ['approved', 'sent_remote_input', 'opened_intent']) {
    await assertFails(setDoc(
      doc(db, `smartReplyDrafts/draft_${status}`),
      draftData('userA', status)
    ));
  }
});

test('actual Firestore rules reject downgrading an approved draft', async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, 'smartReplyDrafts/draft_approved'), {
      ...draftData('userA', 'approved'),
      createdAt: new Date(),
      updatedAt: new Date()
    });
  });

  const db = testEnv.authenticatedContext('userA', { email_verified: true }).firestore();
  await assertFails(updateDoc(doc(db, 'smartReplyDrafts/draft_approved'), {
    status: 'waiting_approval',
    updatedAt: serverTimestamp()
  }));
});

test('actual Firestore rules enforce per-user ownership', async () => {
  const db = testEnv.authenticatedContext('userB', { email_verified: true }).firestore();
  await assertFails(setDoc(doc(db, 'communicationEvents/event_001'), eventData('userB')));
  await assertFails(updateDoc(doc(db, 'communicationEvents/event_001'), {
    summary: 'Attempted cross-account modification',
    updatedAt: serverTimestamp()
  }));
});

test('actual Firestore rules reject unverified accounts', async () => {
  const db = testEnv.authenticatedContext('userC', { email_verified: false }).firestore();
  await assertFails(setDoc(doc(db, 'communicationEvents/event_unverified'), eventData('userC')));
});

test('actual Firestore rules reject client approval and dispatch transitions from waiting_approval', async () => {
  const db = testEnv.authenticatedContext('userA', { email_verified: true }).firestore();
  for (const status of ['approved', 'sent_remote_input', 'opened_intent']) {
    const draftRef = doc(db, `smartReplyDrafts/transition_${status}`);
    await assertSucceeds(setDoc(draftRef, draftData('userA', 'waiting_approval')));
    await assertFails(updateDoc(draftRef, {
      status,
      updatedAt: serverTimestamp()
    }));
  }
});


test('actual Firestore rules only allow confirmed sender mappings to approved owner contacts', async () => {
  const db = testEnv.authenticatedContext('userA', { email_verified: true }).firestore();
  const contact = (approved) => ({
    ownerId: 'userA',
    displayName: approved ? 'Approved Contact' : 'Pending Contact',
    contactType: 'personal',
    approved,
    memoryEnabled: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  await assertSucceeds(setDoc(doc(db, 'contacts/contact_approved'), contact(true)));
  await assertSucceeds(setDoc(doc(db, 'contacts/contact_pending'), contact(false)));

  const mapping = (contactId) => ({
    ownerId: 'userA',
    senderKey: 'ph_923001234567',
    senderName: 'Unknown Sender',
    phoneNumber: '+923001234567',
    contactId,
    status: 'confirmed',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  await assertFails(setDoc(
    doc(db, 'contactMappings/mapping_to_pending_contact'),
    mapping('contact_pending')
  ));
  await assertSucceeds(setDoc(
    doc(db, 'contactMappings/mapping_to_approved_contact'),
    mapping('contact_approved')
  ));

  const ignoredRef = doc(db, 'contactMappings/mapping_ignored_then_confirmed');
  await assertSucceeds(setDoc(ignoredRef, {
    ownerId: 'userA',
    senderKey: 'ph_923009876543',
    senderName: 'Another Unknown Sender',
    phoneNumber: '+923009876543',
    status: 'ignored',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(ignoredRef, {
    contactId: 'contact_pending',
    status: 'confirmed',
    updatedAt: serverTimestamp()
  }));
});

test('actual Firestore rules reject new contact memories after contact approval is revoked', async () => {
  const db = testEnv.authenticatedContext('userA', { email_verified: true }).firestore();
  await assertSucceeds(setDoc(doc(db, 'contacts/contact_revoked_memory'), {
    ownerId: 'userA',
    displayName: 'Revoked Contact',
    contactType: 'personal',
    approved: false,
    memoryEnabled: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));

  await assertFails(setDoc(doc(db, 'contactMemories/memory_after_revocation'), {
    ownerId: 'userA',
    contactId: 'contact_revoked_memory',
    category: 'communication_preferences',
    memoryTitle: 'Preferred language',
    memoryContent: 'Prefers Roman Urdu.',
    sourceEventIds: ['event_001'],
    confidence: 0.9,
    importance: 'medium',
    status: 'proposed',
    userApproved: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
});


test('actual Firestore rules reject updating existing contact memories after contact approval is revoked', async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, 'contacts/contact_revoked_update'), {
      ownerId: 'userA',
      displayName: 'Revoked Existing Contact',
      contactType: 'personal',
      approved: true,
      memoryEnabled: true,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    await setDoc(doc(adminDb, 'contactMemories/memory_before_revocation'), {
      ownerId: 'userA',
      contactId: 'contact_revoked_update',
      category: 'communication_preferences',
      memoryTitle: 'Preferred language',
      memoryContent: 'Prefers Roman Urdu.',
      sourceEventIds: ['event_001'],
      confidence: 0.9,
      importance: 'medium',
      status: 'proposed',
      userApproved: false,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    await updateDoc(doc(adminDb, 'contacts/contact_revoked_update'), {
      approved: false,
      memoryEnabled: false,
      updatedAt: new Date()
    });
  });

  const db = testEnv.authenticatedContext('userA', { email_verified: true }).firestore();
  await assertFails(updateDoc(doc(db, 'contactMemories/memory_before_revocation'), {
    memoryContent: 'Updated after approval was revoked.',
    updatedAt: serverTimestamp()
  }));
});


test('actual Firestore rules restrict contact and contact-memory deletion to their verified owner', async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, 'contacts/owner_a_contact'), {
      ownerId: 'userA',
      displayName: 'Owner A Contact',
      contactType: 'personal',
      approved: true,
      memoryEnabled: true,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    await setDoc(doc(adminDb, 'contactMemories/owner_a_memory'), {
      ownerId: 'userA',
      contactId: 'owner_a_contact',
      category: 'communication_preferences',
      memoryTitle: 'Preferred language',
      memoryContent: 'Prefers Roman Urdu.',
      sourceEventIds: [],
      confidence: 0.9,
      importance: 'medium',
      status: 'approved',
      userApproved: true,
      createdAt: new Date(),
      updatedAt: new Date()
    });
  });

  const otherUserDb = testEnv.authenticatedContext('userB', { email_verified: true }).firestore();
  await assertFails(deleteDoc(doc(otherUserDb, 'contacts/owner_a_contact')));
  await assertFails(deleteDoc(doc(otherUserDb, 'contactMemories/owner_a_memory')));

  const ownerDb = testEnv.authenticatedContext('userA', { email_verified: true }).firestore();
  await assertSucceeds(deleteDoc(doc(ownerDb, 'contactMemories/owner_a_memory')));
  await assertSucceeds(deleteDoc(doc(ownerDb, 'contacts/owner_a_contact')));
});
