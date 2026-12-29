// Loaded before every unit test file (`node --test --import ./test/setup.mjs`, see the test script). Each test
// process gets its own temp IDE home and settings folder, never the user's real ones or another file's (T-0415). They
// and all a test makes under os.tmpdir() are in the run's temp folder, which goes at the end (test/ownTemp.mjs).
// A test that sets its own for a while keeps doing so.
import fs from 'node:fs';
import path from 'node:path';
import { guardFile } from './hang.mjs';
import { ownTemp } from './ownTemp.mjs';

// Before ownTemp()'s clean-up at the exit: what a test left running may hold the folder open.
guardFile();
const root = fs.mkdtempSync(path.join(ownTemp(), 'file-'));
process.env.OMA_HOME = path.join(root, 'home');
process.env.OMA_DATA_DIR = path.join(root, 'settings');
fs.mkdirSync(process.env.OMA_HOME, { recursive: true });
