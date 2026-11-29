import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whisperEngine } from '../src/main/voice/whisper';

// Node stands in for whisper-server: `--help` ends with 0, and the server's arguments (`-m …`) make it end at once
// with 9 (bad option), as a server does that cannot load its model or a DLL.
test('whisperEngine: a server that ends before it answers is "exit" with its code, and is not started again at once', { timeout: 30_000 }, async () => {
  let failed!: () => void;
  const down = new Promise<void>((r) => { failed = r; });
  const e = whisperEngine({
    bin: () => process.execPath,
    model: () => 'model.bin',
    vad: () => null,
    lang: () => 'en',
    prompt: () => '',
    where: () => [process.execPath],
    version: () => 'test',
    log: (msg) => { if (msg === 'voice: whisper-server') failed(); },
    note: () => {},
  });
  try {
    assert.equal(await e.ready(), null);
    await down;
    assert.deepEqual(await e.view(), { ok: false, fault: 'exit', code: '9', version: 'test' });
    assert.equal(await e.ready(), 'engine');
    assert.equal((await e.check()).ok, true);
  } finally {
    e.stop();
  }
});
