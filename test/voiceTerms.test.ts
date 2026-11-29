import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseName, cleanTerms, estTokens, identifiers, voicePrompt, voiceTerms } from '../src/shared/voiceTerms';

test('voice terms: code-like words of a message are kept, plain words are not', () => {
  assert.deepEqual(identifiers('chat.ts의 planPaste가 줄바꿈을 잃어, T-0202 하고 W-22 봐 줘 (src/main/voice.ts). Fix it'),
    ['chat.ts', 'planPaste', 'T-0202', 'W-22', 'src/main/voice.ts']);
  assert.deepEqual(identifiers('the PR and CI for agent/t-0202 and MAX_LEN'), ['PR', 'CI', 'agent/t-0202', 'MAX_LEN']);
  assert.deepEqual(identifiers('a b ok "Hello" world.'), []);
  assert.deepEqual(identifiers('follow-up and/or built-in, e.g. OK at 9 PM, oh-my-agent-ide'), ['oh-my-agent-ide']);
});

test('voice terms: a path is said by its file name', () => {
  assert.equal(baseName('src/main/voice/whisper.ts'), 'whisper.ts');
  assert.equal(baseName('C:\\x\\y.md'), 'y.md');
  assert.equal(baseName('README.md'), 'README.md');
});

test('voice terms: the user words first, then repositories, work, files and the chat, each once', () => {
  const terms = voiceTerms({
    user: ['Oh My Agent', 'whisper.cpp'],
    repos: ['oh-my-agent-ide', 'Whisper.cpp'],
    work: ['T-0202', 'agent/t-0202'],
    files: ['src/main/voice/whisper.ts', 'src/main/chat.ts'],
    chat: ['chat.ts 고쳐 줘', 'planPaste 봐 줘'],
  });
  assert.deepEqual(terms, ['Oh My Agent', 'whisper.cpp', 'oh-my-agent-ide', 'T-0202', 'agent/t-0202', 'whisper.ts', 'chat.ts', 'planPaste']);
});

test('voice terms: tokens are over-counted: a Hangul syllable two, Latin one per two letters, marks one', () => {
  assert.equal(estTokens('저장소'), 6);
  assert.equal(estTokens('chat.ts'), 4);
  assert.equal(estTokens('PR 올려'), 5);
  assert.equal(estTokens('T-0202'), 6);
});

test('voice terms: the words that fit the budget come first in order, and go before the sentence reversed', () => {
  const p = voicePrompt('base', ['alpha.ts', 'beta.ts', 'gamma.ts'], 14);
  assert.equal(p.prompt, 'beta.ts, alpha.ts, base');
  assert.equal(p.used, 2);
  assert.equal(p.total, 3);
  assert.equal(voicePrompt('base', []).prompt, 'base');
  assert.equal(voicePrompt('base', ['x'.repeat(500)]).prompt, 'base');
});

test("voice terms: the user's words are trimmed, each once, and long or empty ones dropped", () => {
  assert.deepEqual(cleanTerms(['  chat.ts ', 'Chat.ts', '', 'a  b', 'x'.repeat(49), 3]), ['chat.ts', 'a b']);
  assert.deepEqual(cleanTerms('chat.ts'), []);
  assert.equal(cleanTerms(Array.from({ length: 300 }, (_, i) => `w${i}`)).length, 200);
});
