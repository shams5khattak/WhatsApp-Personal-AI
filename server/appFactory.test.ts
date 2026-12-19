import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../server.ts';

test('server exposes an app factory without starting a listener on import', () => {
  assert.equal(typeof createApp, 'function');
});
