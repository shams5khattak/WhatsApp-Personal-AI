import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../server.ts';

test('createApp builds an API-only Express app without opening a listener', async () => {
  const app = await createApp({
    startScheduler: false,
    serveFrontend: false,
  });

  assert.equal(typeof app, 'function');
  assert.equal(typeof app.handle, 'function');
});
