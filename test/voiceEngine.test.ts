import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineBlocks, engineView, exitText, faultText, type EngineFacts } from '../src/shared/voiceEngine';

const V = 'whisper.cpp v1.9.6';
const facts = (o: Partial<EngineFacts> = {}): EngineFacts => ({ bin: '/app/whisper/whisper-server', probe: { code: 0 }, server: null, version: V, ...o });

test('voiceEngine: the program there, starting, and no failed server is ready, with its version', () => {
  assert.deepEqual(engineView(facts()), { ok: true, fault: null, code: '', version: V });
});

test('voiceEngine: no program anywhere is "bin", whatever else is known', () => {
  assert.deepEqual(engineView(facts({ bin: null, probe: null, version: '' })), { ok: false, fault: 'bin', code: '', version: '' });
  assert.equal(engineView(facts({ bin: null, server: { code: 1 } })).fault, 'bin');
});

test('voiceEngine: a program the OS will not start is "spawn" with its error code', () => {
  assert.deepEqual(engineView(facts({ probe: { error: 'EACCES' } })), { ok: false, fault: 'spawn', code: 'EACCES', version: V });
  assert.equal(engineView(facts({ server: { error: 'ENOENT' } })).code, 'ENOENT');
});

test('voiceEngine: Windows exit codes for a missing or broken DLL are "dll", written as Windows writes them', () => {
  assert.deepEqual(engineView(facts({ probe: { code: 3221225781 } })), { ok: false, fault: 'dll', code: '0xC0000135', version: V });
  assert.equal(engineView(facts({ probe: { code: 0xc000007b } })).fault, 'dll');
  assert.equal(engineView(facts({ probe: { code: 0xc0000139 } })).fault, 'dll');
  assert.equal(engineView(facts({ server: { code: -1073741515 } })).fault, 'dll');
});

test('voiceEngine: --help that ends badly, or a signal, is "exit" with the code or the signal', () => {
  assert.deepEqual(engineView(facts({ probe: { code: 3 } })), { ok: false, fault: 'exit', code: '3', version: V });
  assert.deepEqual(engineView(facts({ probe: { code: null, signal: 'SIGKILL' } })), { ok: false, fault: 'exit', code: 'SIGKILL', version: V });
});

test('voiceEngine: a server that ended, even with 0, is "exit"; one that never answered is "start"', () => {
  assert.deepEqual(engineView(facts({ server: { code: 0, signal: null } })), { ok: false, fault: 'exit', code: '0', version: V });
  assert.deepEqual(engineView(facts({ server: { code: 1 } })), { ok: false, fault: 'exit', code: '1', version: V });
  assert.deepEqual(engineView(facts({ server: { timeout: true } })), { ok: false, fault: 'start', code: '', version: V });
  assert.equal(engineView(facts({ probe: { timeout: true } })).fault, 'start');
});

test('voiceEngine: the program comes before the server: a --help fault is what shows', () => {
  assert.equal(engineView(facts({ probe: { error: 'EPERM' }, server: { timeout: true } })).fault, 'spawn');
});

test('voiceEngine: before --help ran, a program that is there is not a fault', () => {
  assert.equal(engineView(facts({ probe: null })).ok, true);
});

test('voiceEngine: exit codes: small as they are, Windows errors in hex, the signal when there is no code', () => {
  assert.equal(exitText(1), '1');
  assert.equal(exitText(0), '0');
  assert.equal(exitText(3221225781), '0xC0000135');
  assert.equal(exitText(-1073741515), '0xC0000135');
  assert.equal(exitText(null, 'SIGTERM'), 'SIGTERM');
  assert.equal(exitText(undefined), '');
});

test('voiceEngine: a missing or broken program blocks a recording until it changes, cooled or not', () => {
  assert.equal(engineBlocks(facts({ bin: null }), true), true);
  assert.equal(engineBlocks(facts({ probe: { error: 'ENOENT' } }), true), true);
  assert.equal(engineBlocks(facts({ probe: { code: 0xc0000135 } }), true), true);
});

test('voiceEngine: a failed server start blocks only until its wait is over, then it is tried again', () => {
  assert.equal(engineBlocks(facts({ server: { code: 1 } }), false), true);
  assert.equal(engineBlocks(facts({ server: { code: 1 } }), true), false);
  assert.equal(engineBlocks(facts(), false), false);
});

test('voiceEngine: the short value Settings shows: the fault, and its code after a dot when there is one', () => {
  const t = (k: string) => ({ 'set.voiceFault.bin': 'Engine missing', 'set.voiceFault.dll': 'DLL missing', 'set.voiceFault.spawn': 'Could not start' } as Record<string, string>)[k] ?? k;
  assert.equal(faultText(engineView(facts({ bin: null })), t), 'Engine missing');
  assert.equal(faultText(engineView(facts({ probe: { code: 3221225781 } })), t), 'DLL missing · 0xC0000135');
  assert.equal(faultText(engineView(facts({ probe: { error: 'EACCES' } })), t), 'Could not start · EACCES');
  assert.equal(faultText(engineView(facts()), t), '');
});
