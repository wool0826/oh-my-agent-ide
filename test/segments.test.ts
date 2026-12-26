import { test } from 'node:test';
import assert from 'node:assert/strict';
import { segHtml, segStop } from '../src/shared/segments';

test('segments: each segment says what it chooses, and only the chosen one is a Tab stop', () => {
  assert.equal(segHtml({ label: 'Group <by>', action: 'group', cur: 'area', cls: 'seg-s', opts: [{ v: 'topic', label: 'Topic' }, { v: 'area', label: 'Area & more' }] }),
    '<span class="seg seg-s" role="radiogroup" aria-label="Group &lt;by&gt;">'
    + '<button type="button" role="radio" data-action="group" data-v="topic" aria-checked="false" tabindex="-1">Topic</button>'
    + '<button type="button" role="radio" data-action="group" data-v="area" aria-checked="true" tabindex="0">Area &amp; more</button></span>');
});

test('segments: a segment can carry ready markup, a tooltip and no press', () => {
  const html = segHtml({ label: 'Files', cur: 'a', attrs: ' data-id="b1"', groupAttrs: ' data-tip="All"', before: '<input type="hidden">', opts: [{ v: 'a', html: 'a.mjs<small>+1</small>' }, { v: 'b', label: 'b', tip: 'The "b" file', disabled: true }] });
  assert.equal(html, '<span class="seg" role="radiogroup" aria-label="Files" data-tip="All"><input type="hidden">'
    + '<button type="button" role="radio" data-id="b1" data-v="a" aria-checked="true" tabindex="0">a.mjs<small>+1</small></button>'
    + '<button type="button" role="radio" data-id="b1" data-v="b" aria-checked="false" tabindex="-1" aria-label="The &quot;b&quot; file" data-tip="The &quot;b&quot; file" disabled>b</button></span>');
});

test('segments: with nothing chosen, or a choice that is off, Tab still reaches the group', () => {
  assert.equal(segStop('b', [{ v: 'a' }, { v: 'b' }]), 1);
  assert.equal(segStop(null, [{ v: 'a' }, { v: 'b' }]), 0);
  assert.equal(segStop('b', [{ v: 'a', disabled: true }, { v: 'b', disabled: true }, { v: 'c' }]), 2);
  assert.equal(segStop('a', [{ v: 'a', disabled: true }]), -1);
});
