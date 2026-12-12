import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_RUN_ARG, botRunArg, botRunCommand, shellWord } from '../src/shared/botCli';

test('botCli: a launch names its bot with --bot-run <name> or --bot-run=<name>, anywhere among its arguments', () => {
  assert.equal(botRunArg(['app.exe', BOT_RUN_ARG, 'release']), 'release');
  assert.equal(botRunArg(['electron', '/src/app', '--hidden', '--bot-run=ci-watch']), 'ci-watch');
  assert.equal(botRunArg(['app.exe', '--bot-run']), null);
  assert.equal(botRunArg(['app.exe', '--bot-run', '--hidden']), null);
  assert.equal(botRunArg(['app.exe', '--bot-run=  ']), null);
  assert.equal(botRunArg(['app.exe', '--quick']), null);
});

test('botCli: a word is quoted only when it has to be, for PowerShell on Windows and a POSIX shell elsewhere', () => {
  assert.equal(shellWord('C:\\Apps\\oma.exe', true), 'C:\\Apps\\oma.exe');
  assert.equal(shellWord('C:\\Program Files\\Oh My Agent IDE.exe', true), "'C:\\Program Files\\Oh My Agent IDE.exe'");
  assert.equal(shellWord("it's", true), "'it''s'");
  // A comma is an array to PowerShell and a leading @ splats: quoted there, not in a POSIX shell.
  assert.equal(shellWord('C:\\x,y\\oma.exe', true), "'C:\\x,y\\oma.exe'");
  assert.equal(shellWord('@args', true), "'@args'");
  assert.equal(shellWord('/x,y/oma', false), '/x,y/oma');
  assert.equal(shellWord('/Applications/Oh My Agent IDE.app/Contents/MacOS/Oh My Agent IDE', false), "'/Applications/Oh My Agent IDE.app/Contents/MacOS/Oh My Agent IDE'");
  assert.equal(shellWord("it's", false), "'it'\\''s'");
  assert.equal(shellWord('/usr/bin/oma', false), '/usr/bin/oma');
  assert.equal(shellWord('', false), "''");
});

test('botCli: the line to copy runs the program with --bot-run and the name; PowerShell calls a quoted program with &', () => {
  assert.equal(botRunCommand(['C:\\Program Files\\Oh My Agent IDE.exe'], 'release', 'win32'), "& 'C:\\Program Files\\Oh My Agent IDE.exe' --bot-run release");
  assert.equal(botRunCommand(['/opt/oma/oma', '/src/app'], 'ci-watch', 'linux'), '/opt/oma/oma /src/app --bot-run ci-watch');
  // A new bot with no name yet.
  assert.equal(botRunCommand(['/opt/oma/oma'], '  ', 'darwin'), '/opt/oma/oma --bot-run <name>');
});
