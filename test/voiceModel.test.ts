import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VOICE_MODELS, cleanHeard, downloadText, partialDue, rangeReply, resumeFrom, serverArgs, serverBin, serverThreads, sizeText, splitPartial, tooShort, voiceModel, wavFile } from '../src/shared/voiceModel';

test('voice model: an unknown id is the default 5-bit model', () => {
  assert.equal(voiceModel('large-v3-turbo-q8_0').file, 'ggml-large-v3-turbo-q8_0.bin');
  assert.equal(voiceModel('tiny').id, VOICE_MODELS[0].id);
  assert.match(VOICE_MODELS[0].sha256, /^[0-9a-f]{64}$/);
});

test('voice model: a download shows its percent and megabytes, the size in gigabytes', () => {
  assert.equal(downloadText(252e6, 600e6), '42% · 252 / 600 MB');
  assert.equal(downloadText(0, 0), '0% · 0 / 0 MB');
  assert.equal(downloadText(700, 600), '100% · 0 / 0 MB');
  assert.equal(sizeText(574041195), '0.6 GB');
});

test('voice model: the WAV file has a 44-byte header and the samples little-endian', () => {
  const w = wavFile(Int16Array.from([1, -2]));
  const v = new DataView(w.buffer);
  assert.equal(w.length, 48);
  assert.equal(String.fromCharCode(...w.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...w.slice(8, 16)), 'WAVEfmt ');
  assert.equal(v.getUint32(24, true), 16000);
  assert.equal(v.getUint32(40, true), 4);
  assert.equal(v.getInt16(44, true), 1);
  assert.equal(v.getInt16(46, true), -2);
});

test("voice model: Whisper's silence phrases and tags go, a sentence that has them inside stays", () => {
  assert.equal(cleanHeard('시청해 주셔서 감사합니다.'), '');
  assert.equal(cleanHeard(' Thanks for watching! '), '');
  assert.equal(cleanHeard('[음악]\n챗.ts 고쳐 줘'), '챗.ts 고쳐 줘');
  assert.equal(cleanHeard('도와줘서 감사합니다 이제 PR 올려'), '도와줘서 감사합니다 이제 PR 올려');
  assert.equal(cleanHeard('감사합니다.'), '감사합니다.');
  assert.equal(cleanHeard('첫 줄\n둘째 줄'), '첫 줄 둘째 줄');
});

test('voice model: the words two passes agree on are settled, the rest and the last word are grey', () => {
  assert.deepEqual(splitPartial('', '오마이 에이전트'), { done: '', pending: '오마이 에이전트' });
  assert.deepEqual(splitPartial('오마이 에이전트', '오마이 에이전트 IDE 저장'), { done: '오마이 에이전트', pending: 'IDE 저장' });
  assert.deepEqual(splitPartial('오마이 에이전트 IDE', '오마이 에이전트 IDE'), { done: '오마이 에이전트', pending: 'IDE' });
  assert.deepEqual(splitPartial('a b', ''), { done: '', pending: '' });
});

test('voice model: under 0.4 s is too short to ask the engine', () => {
  assert.equal(tooShort(6000), true);
  assert.equal(tooShort(6400), false);
});

test('voice model: the server listens on localhost in Korean, with VAD when its model is there', () => {
  assert.deepEqual(serverArgs({ model: 'm.bin', port: 4123, threads: 0, vad: null }), ['-m', 'm.bin', '--host', '127.0.0.1', '--port', '4123', '-t', '1', '-l', 'ko', '--no-timestamps']);
  assert.deepEqual(serverArgs({ model: 'm.bin', port: 1, threads: 8, vad: 'v.bin', lang: 'en' }).slice(-6), ['-l', 'en', '--no-timestamps', '--vad', '-vm', 'v.bin']);
});

test('voice model: the server program has .exe on Windows and uses all cores but one, at most 8', () => {
  assert.equal(serverBin('win32'), 'whisper-server.exe');
  assert.equal(serverBin('darwin'), 'whisper-server');
  assert.deepEqual([1, 2, 6, 16].map(serverThreads), [1, 1, 5, 8]);
});

test('voice model: a partial pass waits for 0.4 s of sound and then half a second more each time', () => {
  assert.equal(partialDue(6000, 0), false);
  assert.equal(partialDue(8000, 0), true);
  assert.equal(partialDue(12000, 8000), false);
  assert.equal(partialDue(16000, 8000), true);
});

test('voice model: a download goes on after its part, and starts over when the server ignores the range', () => {
  assert.equal(resumeFrom(0, 100), 0);
  assert.equal(resumeFrom(40, 100), 40);
  assert.equal(resumeFrom(100, 100), 0);
  assert.equal(resumeFrom(140, 100), 0);
  assert.equal(rangeReply(206, 40), 'append');
  assert.equal(rangeReply(200, 40), 'restart');
  assert.equal(rangeReply(200, 0), 'restart');
  assert.equal(rangeReply(206, 0), 'fail');
  assert.equal(rangeReply(416, 40), 'fail');
  assert.equal(rangeReply(404, 0), 'fail');
});
