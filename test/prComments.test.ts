import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKER_MARK, adoptCommentMemo, commentRef, commentRefs, ghCommentUse, isWorkerComment, noteCommentUse, reviewNote, reviewPrefix, sortComments, toolResultText,
  type CommentMemo, type PrComment,
} from '../src/shared/prComments';
import { adoptSeen } from '../src/shared/prs';
import { isEventLine } from '../src/shared/chatEvents';
import { isReport } from '../src/shared/thread';

const bash = (command: string) => ghCommentUse('Bash', { command });
const c = (id: string, over: Partial<PrComment> = {}): PrComment => ({ id, author: 'me', body: 'rename x', where: 'conversation', at: null, ref: null, ...over });

test('prComments: a GitHub link gives its comment anchor', () => {
  assert.equal(commentRef('https://github.com/o/r/pull/1#issuecomment-123'), 'issuecomment-123');
  assert.equal(commentRef('https://github.com/o/r/pull/1#discussion_r45'), 'discussion_r45');
  assert.equal(commentRef('https://github.com/o/r/pull/1#pullrequestreview-6'), 'pullrequestreview-6');
  assert.equal(commentRef('https://github.com/o/r/pull/1'), null);
  assert.equal(commentRef(undefined), null);
  assert.deepEqual(commentRefs('a #issuecomment-1 b "html_url":"x/pull/1#discussion_r2" again #issuecomment-1'), ['issuecomment-1', 'discussion_r2']);
});

test('prComments: the Worker mark is found however it is spaced or cased', () => {
  assert.ok(isWorkerComment(`Renamed in abc123.\n\n${WORKER_MARK}`));
  assert.ok(isWorkerComment('done <!--OMA-Worker-->'));
  assert.equal(isWorkerComment('please rename x'), false);
});

test('prComments: gh commands that post a PR comment are writes', () => {
  for (const cmd of [
    'gh pr comment 12 --body "Fixed"',
    'cd repo && gh issue comment 12 -b ok',
    'gh pr review 12 --comment -b "note"',
    'gh api repos/o/r/pulls/1/comments/9/replies -f body="Done"',
    'gh api repos/o/r/pulls/1/comments/9/replies -fbody=Done',
    'gh api -X POST repos/o/r/issues/1/comments --input body.json',
    "gh api --method=PATCH 'repos/o/r/issues/comments/5' -f body=x",
    'gh api graphql -f query=\'mutation { addPullRequestReviewThreadReply(input: {}) { comment { id } } }\'',
  ]) assert.deepEqual(bash(cmd), { read: false, write: true, prs: [] }, cmd);
});

test('prComments: gh commands that list PR comments are reads of that PR, or of the branch\'s own PR', () => {
  for (const [cmd, pr] of [
    ['gh pr view 12 --comments', '12'],
    ['gh pr view -c 12', '12'],
    ['gh pr view --comments', ''],
    ['gh pr view agent/t-1 --json comments,reviews', ''],
    ['gh pr view https://github.com/o/r/pull/1 --json comments,reviews', '1'],
    ['gh api repos/o/r/pulls/1/comments --paginate', '1'],
    ['gh api -X GET repos/o/r/issues/7/comments -f per_page=100', '7'],
    ["gh api graphql -f query='{ repository(owner:\"o\", name:\"r\") { pullRequest(number: 3) { reviewThreads(first:50) { nodes { id } } } } }'", '3'],
  ] as const) assert.deepEqual(bash(cmd), { read: true, write: false, prs: [pr] }, cmd);
});

test('prComments: other gh and shell calls are neither, and a line that does both is both', () => {
  for (const cmd of [
    'gh pr view 12', 'gh pr view 12 --json state,mergeable', 'gh pr checks 12', 'gh api repos/o/r/pulls/1',
    'gh api repos/o/r/pulls/comments/5', 'git commit -m "gh pr comment 1 -b x"', 'echo "gh pr view 12 --comments"', 'echo hi',
  ]) assert.equal(bash(cmd), null, cmd);
  assert.deepEqual(bash('gh api repos/o/r/pulls/1/comments && gh pr comment 1 -b ok'), { read: true, write: true, prs: ['1'] });
  assert.deepEqual(ghCommentUse('PowerShell', { command: 'gh pr comment 1 -b ok; gh pr view 1' }), { read: false, write: true, prs: [] });
  assert.equal(ghCommentUse('Read', { command: 'gh pr comment 1 -b ok' }), null);
  assert.equal(ghCommentUse('Bash', null), null);
});

test('prComments: a Monitor watching for new comments does not count the earlier ones as read (T-0611)', () => {
  assert.equal(ghCommentUse('Monitor', { command: 'while true; do gh api "repos/o/r/issues/1/comments?since=$last"; sleep 30; done' }), null);
  assert.equal(ghCommentUse('Monitor', { command: 'gh pr view 1 --comments' }), null);
});

test('prComments: a tool result is its text or its text blocks', () => {
  assert.equal(toolResultText('a'), 'a');
  assert.equal(toolResultText([{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }]), 'a\n\nb');
  assert.equal(toolResultText(undefined), '');
});

test('prComments: a post keeps the links gh printed; a read keeps its time per PR and none of the links it listed', () => {
  const m: CommentMemo = { seenCommentIds: [] };
  noteCommentUse(m, { read: false, write: true, prs: [] }, 'https://github.com/o/r/pull/1#issuecomment-7\n', '2026-12-14T10:00:00Z');
  assert.deepEqual(m.ownCommentRefs, ['issuecomment-7']);
  noteCommentUse(m, { read: true, write: true, prs: ['1'] }, '#issuecomment-8 #issuecomment-9', '2026-12-14T10:05:00Z');
  noteCommentUse(m, { read: true, write: false, prs: [''] }, '', '2026-12-14T10:06:00Z');
  assert.deepEqual(m.ownCommentRefs, ['issuecomment-7']);
  assert.deepEqual(m.commentReads, { 1: '2026-12-14T10:05:00Z', '': '2026-12-14T10:06:00Z' });
});

test('prComments: the Worker\'s own comments and the ones written before it read them are quiet; the rest are fresh', () => {
  const memo: CommentMemo = { seenCommentIds: ['c:old'], ownCommentRefs: ['discussion_r5'], commentReads: { 12: '2026-12-14T10:00:00Z' } };
  const { fresh, quiet } = sortComments([
    c('c:old'),
    c('c:mark', { body: `Renamed.\n${WORKER_MARK}`, at: '2026-12-14T11:00:00Z' }),
    c('i:5', { ref: 'discussion_r5', at: '2026-12-14T11:00:00Z' }),
    c('c:read', { at: '2026-12-14T09:59:59Z' }),
    c('c:same', { at: '2026-12-14T10:00:00Z' }),
    c('r:undated'),
  ], memo, '12');
  assert.deepEqual(quiet.map((x) => x.id), ['c:mark', 'i:5', 'c:read']);
  assert.deepEqual(fresh.map((x) => x.id), ['c:same', 'r:undated']);
});

test('prComments: a read of another PR hides nothing on this one; a read of the branch\'s own PR does', () => {
  const list = [c('c:1', { at: '2026-12-14T09:00:00Z' })];
  assert.equal(sortComments(list, { seenCommentIds: [], commentReads: { 99: '2026-12-14T10:00:00Z' } }, '12').fresh.length, 1);
  assert.equal(sortComments(list, { seenCommentIds: [], commentReads: { '': '2026-12-14T10:00:00Z' } }, '12').quiet.length, 1);
  assert.equal(sortComments(list, { seenCommentIds: [] }, '12').fresh.length, 1);
});

test('prComments: the task taking a round knows what every task on the PR knew', () => {
  const owner = { seenCommentIds: ['c:1'], seenCiRuns: [] as string[], ownCommentRefs: ['issuecomment-1'], commentReads: { 1: '2026-12-14T09:00:00Z' } };
  const follow = { seenCommentIds: [], seenCiRuns: [] as string[], ownCommentRefs: ['discussion_r2'], commentReads: { 1: '2026-12-14T10:00:00Z', '': '2026-12-14T08:00:00Z' } };
  adoptSeen(owner, [owner, follow]);
  assert.deepEqual(owner.ownCommentRefs, ['issuecomment-1', 'discussion_r2']);
  assert.deepEqual(owner.commentReads, { 1: '2026-12-14T10:00:00Z', '': '2026-12-14T08:00:00Z' });
  const bare: CommentMemo = { seenCommentIds: [] };
  adoptCommentMemo(bare, [{ seenCommentIds: [] }]);
  assert.deepEqual([bare.ownCommentRefs, bare.commentReads], [undefined, undefined]);
});

test('prComments: a review round\'s result is a row in the chat, not a report the Dispatcher answers', () => {
  const card = { id: 'x', ts: '2026-12-14T10:00:00Z', kind: 'result', ref: 'T-1', ev: { k: 'review' as const, task: 'T-1', n: 2 } };
  assert.ok(isEventLine(card));
  assert.equal(isReport(card), false);
  assert.ok(isReport({ kind: 'result', ref: 'T-1' }));
  assert.ok(reviewNote('T-1', 'W-01 T-1 "A" review fixed: x').startsWith(reviewPrefix('T-1')));
});
