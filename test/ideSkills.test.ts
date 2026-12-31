import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_COMMANDS, IDE_SKILLS, IDE_SKILL_NAMES, heldTurns, ideCardText, ideSkillNote, ideSkillOf, ideSkillText } from '../src/shared/ideSkills';
import { boardLines } from '../src/shared/ideSkills/status';
import { parseFakeScript } from '../src/shared/fakeScript';

const at = { memory: '/home/memory', backup: '/home/data/backups/memory-1', board: ['- Merge queue: empty'] };

test('ideSkills: a message runs the command its first word names, whatever follows', () => {
  assert.equal(ideSkillOf('/memory-tidy'), 'memory-tidy');
  assert.equal(ideSkillOf('/memory-tidy only ui'), 'memory-tidy');
  assert.equal(ideSkillOf('/Memory-Compact\nleave decisions'), 'memory-compact');
  assert.equal(ideSkillOf('  /status '), 'status');
});

test('ideSkills: other messages run nothing', () => {
  for (const text of ['', '/', '/compact', '/new', '/memory', '/memory-tidy-up', '/status/x', '/statuses', 'run /status', '> quoted\n\n/status']) assert.equal(ideSkillOf(text), null, text);
});

test('ideSkills: a picked command goes first, with the rest of the composer after its name', () => {
  assert.equal(ideSkillText('/mem', { start: 0, query: 'mem' }, 'memory-tidy'), '/memory-tidy');
  assert.equal(ideSkillText('only ui\n/mem', { start: 8, query: 'mem' }, 'memory-tidy'), '/memory-tidy only ui');
  assert.equal(ideSkillText('one\n/\ntwo', { start: 4, query: '' }, 'status'), '/status one\ntwo');
});

test('ideSkills: each command has instructions between its marks, and none that a fake script reads', () => {
  for (const name of IDE_SKILL_NAMES) {
    const note = ideSkillNote(name, at);
    assert.ok(note.startsWith(`[IDE command /${name}]`));
    assert.ok(note.endsWith('[End of IDE command]'));
    assert.deepEqual(parseFakeScript(note), parseFakeScript(''));
  }
});

test('ideSkills: a command that changes memory is backed up, names its copy and waits for the user\'s own answer', () => {
  assert.deepEqual(IDE_SKILL_NAMES.filter((n) => IDE_SKILLS[n].backsUp), CARD_COMMANDS);
  for (const name of CARD_COMMANDS) {
    const note = ideSkillNote(name, at);
    assert.ok(note.includes(at.backup));
    assert.ok(note.includes(`request_decision with needs_user true and ide_command ${name}:`));
    assert.match(note, /while they are away does not count/);
  }
});

test('ideSkills: the answer to a command\'s card comes with its rules, its copy and what the card proposed', () => {
  const said = ideCardText('memory-tidy', at, 'preferences.md: "- Old" -> remove');
  assert.ok(said.includes(ideSkillNote('memory-tidy', at)));
  assert.ok(said.includes('[What the card said]\npreferences.md: "- Old" -> remove\n'));
  assert.ok(!ideCardText('memory-tidy', at, ' ').includes('[What the card said]'));
});

test('ideSkills: of messages held on the phone a command goes by itself, the others together in their order', () => {
  const turns = (...texts: string[]) => heldTurns(texts.map((text) => ({ text }))).map((x) => x.map((y) => y.text));
  assert.deepEqual(turns('a', 'b'), [['a', 'b']]);
  assert.deepEqual(turns('a', '/memory-tidy ui', 'b', 'c'), [['a'], ['/memory-tidy ui'], ['b', 'c']]);
  assert.deepEqual(turns('/memory-tidy', '/memory-compact'), [['/memory-tidy'], ['/memory-compact']]);
  assert.deepEqual(turns(), []);
});

test('ideSkills: /status is told the open decisions and the merge queue, which no tool shows', () => {
  const d = (over: object) => ({ status: 'pending' as const, source: 'permission' as const, workerId: 'W-01', taskId: 'T-0001', title: 'Allow it?', code: null, ...over });
  const lines = boardLines([d({}), d({ status: 'answered' }), d({ source: 'dispatcher', workerId: null, taskId: null, title: 'Which one?' })], [{ taskId: 'T-0002', phase: 'testing' }, { taskId: 'T-0003', phase: 'waiting' }], (x) => x.title);
  assert.deepEqual(lines, [
    '- Open decisions: 2', '  - W-01, T-0001, permission: Allow it?', '  - Dispatcher, dispatcher: Which one?',
    '- Merge queue: 1. T-0002 (testing), 2. T-0003 (waiting)',
  ]);
  assert.deepEqual(boardLines([], [], (x) => x.title), ['- Open decisions: none', '- Merge queue: empty']);
  assert.ok(ideSkillNote('status', { ...at, board: lines }).includes(lines.join('\n')));
});
