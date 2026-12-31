// Answering a "!" run (T-0870): when it asks, which keys go to it, what is never shown (shared/shellInput.ts), and what
// output reads like when a program draws over it (shared/runScreen.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerable, asksOnScreen, dropEcho, hideSecrets, holdSecret, LINE_ENV, runAsks, runKeyBytes, runKeyOf } from '../src/shared/shellInput';
import { RunScreen, TtyText, WholeCodes } from '../src/shared/runScreen';
import { addOutput } from '../src/shared/shell';

const key = (k: string, o: Partial<KeyboardEvent> = {}) => ({ key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });
const EMPTY = { empty: true, selection: false, picking: false };

test('run input: an unfinished line that reads as a question asks', () => {
  for (const q of ['Continue? [y/N] ', 'a\nOverwrite (yes/no)', 'package name: (ni) ', 'Name: ', '> ', 'Ok to proceed? (y) ']) assert.equal(runAsks(q), 'text', q);
  for (const q of ['', 'done\n', 'Name:\n', 'Building 50%', '....', 'Downloading (50%)']) assert.equal(runAsks(q), null, q);
});

test('run input: a password, passphrase, token or code is asked for in secret; a yes or no about one is not', () => {
  for (const q of ['Password: ', "Enter passphrase for key 'id': ", '[sudo] password for me: ', 'Paste your authentication token: ', 'Enter OTP: ', '비밀번호: ']) assert.equal(runAsks(q), 'secret', q);
  assert.equal(runAsks('Reset the password? [y/N] '), 'text');
  assert.equal(runAsks('Username: '), 'text');
});

test('run input: a menu counts as a question only from a program that draws over its output', () => {
  const menu = '? Pick one\n❯ first\n  second';
  assert.equal(runAsks('x\n❯ first\n  second', true), 'text');
  assert.equal(runAsks(menu.replace('?', '-')), null);
});

test('run input: keys go to the run or stay with the field', () => {
  assert.equal(runKeyOf(key('Enter'), EMPTY), 'send');
  assert.equal(runKeyOf(key('c', { ctrlKey: true }), { ...EMPTY, empty: false }), 'interrupt');
  assert.equal(runKeyOf(key('c', { ctrlKey: true }), { ...EMPTY, empty: false, selection: true }), null);
  assert.equal(runKeyOf(key('d', { ctrlKey: true }), EMPTY), 'eof');
  assert.equal(runKeyOf(key('z', { ctrlKey: true }), { ...EMPTY, empty: false }), null);
  assert.equal(runKeyOf(key('ArrowUp'), EMPTY), 'up');
  assert.equal(runKeyOf(key('ArrowUp'), { ...EMPTY, empty: false }), null);
  assert.equal(runKeyOf(key(' ', { code: 'Space' }), EMPTY), null);
  assert.equal(runKeyOf(key(' ', { code: 'Space' }), { ...EMPTY, picking: true }), 'space');
  assert.equal(runKeyBytes('eof', 'win32'), '\u001a\r');
  assert.equal(runKeyBytes('eof', 'darwin'), '\u0004');
});

test('run input: only gh commands that ask get their output on the terminal too', () => {
  for (const c of ['gh auth login', 'gh pr create', 'cd x && gh repo delete me/x', 'gh.exe issue create']) assert.equal(asksOnScreen(c), true, c);
  for (const c of ['gh pr list', 'gh pr view 3', 'echo gh pr create', 'npm init', 'gh run watch']) assert.equal(asksOnScreen(c), false, c);
});

test('run input: a line keeps its own output on pipes and only its input on the terminal', () => {
  const sh = answerable({ file: '/bin/zsh', args: ['-lc', 'echo hi'], marked: false }, 'darwin', { out: '/t/out', err: '/t/err' })!;
  assert.deepEqual(sh.args, ['-c', 'o=$1; e=$2; shift 2; exec "$@" >"$o" 2>"$e"', 'sh', '/t/out', '/t/err', '/bin/zsh', '-lc', 'echo hi']);
  const win = answerable({ file: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', 'echo "a & b"'], marked: false }, 'win32', { out: 'O', err: 'E', code: 'C' })!;
  assert.equal(win.args, `/d /v:on /s /c ""powershell.exe" -NoProfile -Command ". ([scriptblock]::Create($env:${LINE_ENV}))" 1>O 2>E & >C echo !errorlevel!"`);
  assert.match(win.env[LINE_ENV], /echo "a & b"$/);
  assert.equal(answerable({ file: 'powershell.exe', args: ['x'.repeat(40_000)], marked: false }, 'win32', { err: 'E' }), null);
});

test('run input: a secret is taken out of its echo, in one piece or several, and out of what prints it', () => {
  assert.deepEqual(dropEcho('hunter2\n', 'hunter2'), { show: '\n', skip: '' });
  const a = dropEcho('hun', 'hunter2');
  assert.deepEqual(a, { show: '', skip: 'ter2' });
  assert.deepEqual(dropEcho('ter2\n', a.skip), { show: '\n', skip: '' });
  assert.deepEqual(dropEcho('\n', 'hunter2'), { show: '\n', skip: '' });
  assert.equal(hideSecrets('token is hunter2!', ['hunter2']), 'token is ••••!');
  assert.equal(hideSecrets('yes', ['y']), 'yes');
  assert.equal(holdSecret('token is hunt', ['hunter2']), 'token is ');
  assert.equal(holdSecret('token is', ['hunter2']), 'token is');
});

test('run screen: output that only goes forward is kept exactly as before', () => {
  const s = new RunScreen(1000);
  let was = '';
  for (const c of ['a\r\nb\rc\n', '\u001b[32mok\u001b[0m', ' 10%\u001b[K\r', '20%\u001b[K\n', '한글\n']) { s.write(c, true); was = addOutput(was, c, 1000); }
  assert.equal(s.out, was);
  assert.equal(s.breaks, was.split('\n').length - 1);
  assert.equal(s.moved, false);
});

test('run screen: a menu drawn again takes the place of the one before', () => {
  const s = new RunScreen(1000);
  s.write('start\n? Pick\n> one\n  two\n', true);
  s.write('\u001b[2A\u001b[J  one\n> two\n', true);
  assert.equal(s.out, 'start\n? Pick\n  one\n> two\n');
  assert.equal(s.breaks, 4);
  s.write('\u001b[3A\u001b[2K\u001b[GPicked two\n\u001b[J', true);
  assert.equal(s.out, 'start\nPicked two\n');
  s.write('end\n', true);
  assert.equal(s.out, 'start\nPicked two\nend\n');
  assert.equal(s.breaks, 3);
});

test('run screen: wide characters take two columns', () => {
  const s = new RunScreen(1000);
  s.write('가나다', true);
  s.write('\u001b[3G라', true);
  assert.equal(s.out, '가라다');
});

test('run screen: the terminal echo comes right behind the question, and its own places on the screen do not matter', () => {
  const s = new RunScreen(1000);
  const tty = new TtyText(50, 500, false);
  s.write('Continue? [y/N] ', true);
  s.write(tty.take('\u001b[?9001h\u001b[?25l\u001b[2J\u001b[m\u001b[Hyes\r\n\u001b]0;C:\\WINDOWS\\cmd.exe\u0007\u001b[?25h'), true);
  s.write('got yes\nAgain? ', true);
  s.write(tty.take('no\r'), true);
  s.write(tty.take('\n'), true);
  assert.equal(s.out, 'Continue? [y/N] yes\ngot yes\nAgain? no\n');
  s.write(tty.take('Username for x:\u001b[1C'), true);
  assert.equal(s.out, 'Continue? [y/N] yes\ngot yes\nAgain? no\nUsername for x: ');
});

test('run screen: a program whose whole output is on the terminal draws its menu in place', () => {
  const s = new RunScreen(1000);
  const tty = new TtyText(50, 500, true);
  s.write(tty.take('\u001b[2J\u001b[m\u001b[H? Where?\u001b[K\r\n> GitHub.com\u001b[m\r\n  Other'), true);
  assert.equal(s.out, '? Where?\n> GitHub.com\n  Other');
  s.write(tty.take('\u001b[2;1H  GitHub.com\r\n> Other'), true);
  assert.equal(s.out, '? Where?\n  GitHub.com\n> Other');
  s.write(tty.take(`\u001b[3;1H${' '.repeat(100)}\u001b[3;1H> Other`), true);
  assert.equal(s.out, '? Where?\n  GitHub.com\n> Other');
  s.write(tty.take('\u001b[H? Where? Other\u001b[K\r\n\u001b[J'), true);
  assert.equal(s.out, '? Where? Other\n');
});

test('run screen: a terminal code cut in two is held until its rest comes', () => {
  const w = new WholeCodes();
  assert.equal(w.take('a\u001b['), 'a');
  assert.equal(w.take('2Ab'), '\u001b[2Ab');
  assert.equal(w.take('c\u001b]0;tit'), 'c');
  assert.equal(w.take('le\u0007d'), '\u001b]0;title\u0007d');
});
