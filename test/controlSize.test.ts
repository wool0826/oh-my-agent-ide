import test from 'node:test';
import assert from 'node:assert/strict';
import { CTL_SIZE, ddCls, iconBtnCls, sureCls } from '../src/shared/controlSize';

test('controlSize: there are two control sizes and a mark, by place', () => {
  assert.deepEqual(CTL_SIZE, { row: 'md', pop: 'md', head: 'lg', set: 'lg', field: 'mark' });
});

test('controlSize: an icon button in a row or popup is the ghost 28', () => {
  assert.equal(iconBtnCls(), 'btn btn-icon btn-ghost');
  assert.equal(iconBtnCls('row'), 'btn btn-icon btn-ghost');
  assert.equal(iconBtnCls('pop'), 'btn btn-icon btn-ghost');
});

test('controlSize: an icon button in a pane head or Settings is the filled 32', () => {
  assert.equal(iconBtnCls('head'), 'btn btn-icon btn-lg');
  assert.equal(iconBtnCls('set'), 'btn btn-icon btn-lg');
});

test('controlSize: a mark inside a field or chip is the ghost 20', () => {
  assert.equal(iconBtnCls('field'), 'btn btn-icon btn-mark btn-ghost');
});

test('controlSize: ghost overrides the place look', () => {
  assert.equal(iconBtnCls('row', false), 'btn btn-icon');
  assert.equal(iconBtnCls('head', true), 'btn btn-icon btn-lg btn-ghost');
});

test('controlSize: a dropdown trigger is compact in a row or popup and full in Settings', () => {
  assert.equal(ddCls('row'), 'dd-sm');
  assert.equal(ddCls('pop'), 'dd-sm');
  assert.equal(ddCls(), '');
  assert.equal(ddCls('set'), '');
});

test('controlSize: an armed press-twice button is filled red to remove and green to merge', () => {
  assert.equal(sureCls(true), 'sure');
  assert.equal(sureCls(true, 'del'), 'sure');
  assert.equal(sureCls(true, 'go'), 'sure sure-go');
});

test('controlSize: an unarmed press-twice button adds no class', () => {
  assert.equal(sureCls(false), '');
  assert.equal(sureCls(false, 'go'), '');
});
