import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Vercel Express function explicitly bundles Firebase project metadata', () => {
  const configPath = path.join(repositoryRoot, 'vercel.json');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
    functions?: Record<string, { includeFiles?: string | string[] }>;
  };

  const serverFunction = config.functions?.['server.ts'];
  assert.ok(serverFunction, 'root server.ts must have an explicit Vercel function configuration');

  const includeFiles = serverFunction.includeFiles;
  const includesFirebaseMetadata = Array.isArray(includeFiles)
    ? includeFiles.includes('firebase-applet-config.json')
    : includeFiles === 'firebase-applet-config.json';

  assert.equal(
    includesFirebaseMetadata,
    true,
    'firebase-applet-config.json must be bundled because firebaseAdmin reads it at runtime',
  );
  assert.equal(
    fs.existsSync(path.join(repositoryRoot, 'firebase-applet-config.json')),
    true,
    'Firebase project metadata file must exist in the repository',
  );
});
