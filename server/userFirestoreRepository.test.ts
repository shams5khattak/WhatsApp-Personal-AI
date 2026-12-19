import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertAllowedUserCollection,
  assertValidDocumentId,
  assertValidOwnerId,
} from './userFirestoreRepository.ts';

test('Firestore repository accepts Firebase UID-safe owner IDs', () => {
  assert.doesNotThrow(() => assertValidOwnerId('firebase_uid-123'));
  assert.throws(() => assertValidOwnerId(''));
  assert.throws(() => assertValidOwnerId('../other-user'));
  assert.throws(() => assertValidOwnerId('user id'));
});

test('Firestore repository allows only known application collections', () => {
  assert.doesNotThrow(() => assertAllowedUserCollection('tasks'));
  assert.doesNotThrow(() => assertAllowedUserCollection('automationExecutions'));
  assert.throws(() => assertAllowedUserCollection('admin'));
  assert.throws(() => assertAllowedUserCollection('users/../secrets'));
});

test('Firestore repository rejects unsafe document IDs', () => {
  assert.doesNotThrow(() => assertValidDocumentId('task_123-abc'));
  assert.throws(() => assertValidDocumentId(''));
  assert.throws(() => assertValidDocumentId('nested/document'));
  assert.throws(() => assertValidDocumentId('..'));
});
