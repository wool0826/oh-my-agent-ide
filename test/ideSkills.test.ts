import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDE_SKILLS, IDE_SKILL_NAMES, ideSkillNote, ideSkillOf, ideSkillText } from '../src/shared/ideSkills';
import { parseFakeScript } from '../src/shared/fakeScript';

const at = { memory: '/home/memory', backup: '/home/data/backups/memory-1' };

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
  assert.deepEqual(IDE_SKILL_NAMES.filter((n) => IDE_SKILLS[n].backsUp), ['memory-tidy', 'memory-compact']);
  for (const name of ['memory-tidy', 'memory-compact'] as const) {
    const note = ideSkillNote(name, at);
    assert.ok(note.includes(at.backup));
    assert.match(note, /request_decision with needs_user true/);
    assert.match(note, /while they are away does not count/);
  }
});
