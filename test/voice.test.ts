import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOLD_MS, allowPermission, cleanVoiceBy, cleanVoiceLang, cleanVoiceMode, downsample, insertSpoken, levelBar, osDictation, releaseAction, rms, toInt16, voiceBy, voiceClock, voiceKeyLabel } from '../src/shared/voice';

test('voice: a press held HOLD_MS or longer is push to talk in both mode, a shorter one keeps recording', () => {
  assert.equal(releaseAction('both', HOLD_MS - 1), 'keep');
  assert.equal(releaseAction('both', HOLD_MS), 'stop');
  assert.equal(releaseAction('ptt', 10), 'stop');
  assert.equal(releaseAction('toggle', 5000), 'keep');
});

test('voice: an unknown mode is both', () => {
  assert.equal(cleanVoiceMode('ptt'), 'ptt');
  assert.equal(cleanVoiceMode('loud'), 'both');
  assert.equal(cleanVoiceMode(undefined), 'both');
});

test('voice: the clock shows minutes and seconds, hours only past an hour', () => {
  assert.equal(voiceClock(0), '00:00');
  assert.equal(voiceClock(7_900), '00:07');
  assert.equal(voiceClock(83_000), '01:23');
  assert.equal(voiceClock(3_723_000), '1:02:03');
  assert.equal(voiceClock(-5), '00:00');
});

test('voice: 48 kHz goes to 16 kHz as the mean of each three samples, across blocks', () => {
  const carry = { pos: 0, sum: 0, n: 0 };
  const a = downsample(Float32Array.from([0.3, 0.3, 0.3, 0.6, 0.6]), 48000, 16000, carry);
  assert.deepEqual([...a].map((x) => +x.toFixed(3)), [0.3]);
  const b = downsample(Float32Array.from([0.6, 0, 0, 0]), 48000, 16000, carry);
  assert.deepEqual([...b].map((x) => +x.toFixed(3)), [0.6, 0]);
  assert.equal(downsample(Float32Array.from([0.1, 0.2]), 16000).length, 2);
});

test('voice: floats become clipped 16-bit samples', () => {
  assert.deepEqual([...toInt16(Float32Array.from([0, 1, -1, 2, -2, 0.5]))], [0, 32767, -32768, 32767, -32768, 16384]);
});

test('voice: loudness is the root mean square, and the wave bar keeps a floor', () => {
  assert.equal(rms(new Float32Array(0)), 0);
  assert.equal(rms(Float32Array.from([0.5, -0.5])), 0.5);
  assert.equal(levelBar(0), 0.08);
  assert.equal(levelBar(1), 1);
  assert.ok(levelBar(0.05) > levelBar(0.01));
});

test('voice: spoken text goes in at the cursor with a space from the words around it', () => {
  assert.deepEqual(insertSpoken('', 0, 0, ' hello '), { value: 'hello', start: 0, end: 5 });
  assert.deepEqual(insertSpoken('Look at', 7, 7, 'this'), { value: 'Look at this', start: 8, end: 12 });
  assert.deepEqual(insertSpoken('ab', 1, 1, 'X'), { value: 'a X b', start: 2, end: 3 });
  assert.deepEqual(insertSpoken('end.', 3, 3, 'word'), { value: 'end word.', start: 4, end: 8 });
  assert.deepEqual(insertSpoken('a \nb', 2, 2, 'x'), { value: 'a x\nb', start: 2, end: 3 });
});

test('voice: spoken text replaces a selection, and nothing said changes nothing', () => {
  assert.deepEqual(insertSpoken('fix the bug now', 4, 11, 'that'), { value: 'fix that now', start: 4, end: 8 });
  assert.deepEqual(insertSpoken('keep', 2, 2, '   '), { value: 'keep', start: 2, end: 2 });
});

test('voice: only the app page may use the microphone, never the camera; other permissions keep the default', () => {
  assert.equal(allowPermission('media', 'file:///app/index.html', ['audio']), true);
  for (const p of ['clipboard-read', 'notifications', 'media']) assert.equal(allowPermission(p, 'oma-view://page/x?v=1', ['audio']), false, p);
  assert.equal(allowPermission('media', 'file:///app/index.html', ['audio', 'video']), false);
  assert.equal(allowPermission('media', 'file:///app/index.html', ['video']), false);
  assert.equal(allowPermission('media', 'file:///app/index.html', []), false);
  assert.equal(allowPermission('media', 'https://example.com/', ['audio']), false);
  assert.equal(allowPermission('notifications', 'https://example.com/', undefined), true);
});

test('voice: the language is Korean, English or auto, and anything else is Korean', () => {
  assert.equal(cleanVoiceLang('en'), 'en');
  assert.equal(cleanVoiceLang('auto'), 'auto');
  assert.equal(cleanVoiceLang('fr'), 'ko');
  assert.equal(cleanVoiceLang(undefined), 'ko');
});

test('voice: the key is written as the platform writes it', () => {
  assert.equal(voiceKeyLabel(true), '⌘⇧M');
  assert.equal(voiceKeyLabel(false), 'Ctrl+Shift+M');
});

test('voice: the method is the app\'s Whisper unless the system\'s dictation is picked', () => {
  assert.equal(cleanVoiceBy('os'), 'os');
  assert.equal(cleanVoiceBy('whisper'), 'whisper');
  assert.equal(cleanVoiceBy('siri'), 'whisper');
  assert.equal(cleanVoiceBy(undefined), 'whisper');
});

test('voice: the system\'s dictation has its key and its settings page on Windows and macOS, and is not there on Linux', () => {
  assert.deepEqual(osDictation('win32'), { key: 'Win+H', settings: 'ms-settings:regionlanguage' });
  assert.equal(osDictation('darwin')?.key, 'Fn Fn');
  assert.match(osDictation('darwin')!.settings, /^x-apple\.systempreferences:.*Dictation$/);
  assert.equal(osDictation('linux'), null);
});

test('voice: the system\'s dictation is in use only where there is one', () => {
  assert.equal(voiceBy('os', 'win32'), 'os');
  assert.equal(voiceBy('os', 'darwin'), 'os');
  assert.equal(voiceBy('os', 'linux'), 'whisper');
  assert.equal(voiceBy('whisper', 'win32'), 'whisper');
  assert.equal(voiceBy(undefined, 'darwin'), 'whisper');
});
