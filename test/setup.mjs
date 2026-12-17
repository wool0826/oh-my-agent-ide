// Loaded before every unit test file (`node --test --import ./test/setup.mjs`, see the test script). Tests get a
// temp IDE home and settings folder, never the user's real ones (T-0415). The runner sets them up once and its test
// processes inherit them; the process that made the folder removes it on exit. A test that sets its own keeps it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.OMA_HOME) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oma-test-'));
  process.env.OMA_HOME = path.join(root, 'home');
  process.env.OMA_DATA_DIR ??= path.join(root, 'settings');
  fs.mkdirSync(process.env.OMA_HOME, { recursive: true });
  process.on('exit', () => {
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* a file still held open; the OS temp cleanup takes it */ }
  });
}
