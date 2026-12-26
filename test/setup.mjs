// Loaded before every unit test file (`node --test --import ./test/setup.mjs`, see the test script). Each test
// process gets its own temp IDE home and settings folder, never the user's real ones or another file's (T-0415),
// and removes them on exit. A test that sets its own for a while keeps doing so.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guardFile } from './hang.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-test-'));
process.env.OMA_HOME = path.join(root, 'home');
process.env.OMA_DATA_DIR = path.join(root, 'settings');
fs.mkdirSync(process.env.OMA_HOME, { recursive: true });
// Before the clean-up below: what a test left running may hold the folder open.
guardFile();
process.on('exit', () => {
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* a file still held open; the OS temp cleanup takes it */ }
});
