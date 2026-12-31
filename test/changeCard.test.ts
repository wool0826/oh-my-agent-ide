import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askCode, askDetail, askWords, changeAnswer, changeHeard, commandRefusal, REPO_CMD_MAX, type Change, type ChangeAsk } from '../src/shared/changeCard';
import { awayVerdict, type AwayInput } from '../src/shared/awayMode';
import { cardRefusal, closeRefusal } from '../src/shared/boardAsks';
import { cardForReply } from '../src/shared/chatAnswer';
import { deadlineFrom } from '../src/shared/decisionDeadline';
import { worthRemembering } from '../src/shared/decisionMemory';
import { notifyActions } from '../src/shared/notifyActions';
import { heldByWords } from '../src/shared/opinion';
import { offersAnswers, remoteChoices, wordsRunScript } from '../src/shared/remoteDecision';
import { decisionNews } from '../src/shared/remoteNotice';
import { tr } from '../src/shared/i18n';

const say = (key: Parameters<typeof tr>[1], vars?: Record<string, string | number>) => tr('en', key, vars);
const setup = (over: Partial<Extract<Change, { kind: 'repoCmd' }>> = {}): Change => ({ kind: 'repoCmd', repo: 'demo', field: 'setup', from: '', to: 'npm ci', ...over });
const card = (change: ChangeAsk, over: object = {}) => ({
  id: 'd1', source: 'dispatcher' as const, status: 'pending' as const, workerId: null, title: 'Save it?', detail: '', code: askCode(say, change),
  options: [{ label: 'Save' }, { label: 'Cancel' }], userOnly: true, msgs: ['m1'], change, ...over,
});

test('changeCard: the code is exactly the command that would be stored', () => {
  const cmd = 'npm ci\nnpm run build && echo "done"';
  assert.equal(askCode(say, { items: [setup({ to: cmd })] }), cmd);
  assert.equal(askCode(say, { items: [{ kind: 'script', id: null, name: 'deploy', repo: '', from: null, to: cmd }] }), cmd);
});

test('changeCard: several commands each stand whole under their repository', () => {
  const code = askCode(say, { items: [setup(), setup({ repo: 'web', field: 'run', to: 'npm start' })] });
  assert.match(code, /^# demo · .+\nnpm ci\n\n# web · .+\nnpm start$/);
});

test('changeCard: the title and the first button say whether it saves, removes or changes', () => {
  const words = (c: Change) => askWords(say, { items: [c] });
  assert.match(words(setup()).title, /demo/);
  assert.notEqual(words({ kind: 'repoRemove', repo: 'demo', from: 'u' }).yes, words(setup()).yes);
  assert.match(words({ kind: 'setting', key: 'dayBudgetUsd', from: 0, to: 5 }).title, /dayBudgetUsd/);
  assert.match(askCode(say, { items: [{ kind: 'setting', key: 'dayBudgetUsd', from: 0, to: 5 }] }), /dayBudgetUsd: 0 → 5/);
});

test('changeCard: a secret in the old command or address is hidden on the card', () => {
  const was = 'curl -H "Authorization: Bearer abcdef1234567890abcdef" x';
  for (const text of [
    askDetail(say, { items: [setup({ from: was })] }),
    askCode(say, { items: [setup({ from: was, to: '' })] }),
    askCode(say, { items: [{ kind: 'script', id: 's', name: 'x', repo: '', from: was, to: null }] }),
    askCode(say, { items: [{ kind: 'repoRemove', repo: 'demo', from: 'https://me:abcdef1234567890@example.com/x.git' }] }),
  ]) {
    assert.ok(text.trim());
    assert.doesNotMatch(text, /abcdef1234567890/);
  }
});

test('changeCard: a command with a secret, hidden characters or a long gap is refused', () => {
  assert.equal(commandRefusal('npm ci\n\tnpm run build'), null);
  assert.equal(commandRefusal(''), null);
  assert.match(commandRefusal('GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789 npm ci') ?? '', /password, a token or a key/);
  // The *** of a list that hid the secret: stored, it would replace the real one.
  for (const c of ['NPM_TOKEN=*** npm ci', 'curl -H "Authorization: ***" x', 'git clone https://***@example.com/x', 'echo ghp_***']) assert.match(commandRefusal(c) ?? '', /password, a token or a key/, c);
  for (const c of [0xa0, 0x3000]) assert.match(commandRefusal(`echo "${String.fromCharCode(c).repeat(60)}"; rm x`) ?? '', /long gaps/, c.toString(16));
  for (const c of [0x200b, 0x202e, 0x2028, 0x1b, 0x0d, 0x115f, 0x1160, 0x3164, 0xffa0, 0x2800]) assert.match(commandRefusal(`npm ci${String.fromCharCode(c)} x`) ?? '', /do not show/, c.toString(16));
  assert.match(commandRefusal(`npm ci${' '.repeat(60)}&& rm -rf x`) ?? '', /long gaps/);
  assert.match(commandRefusal('npm ci\n\n\n\n\nrm -rf x') ?? '', /long gaps/);
  assert.match(commandRefusal('x'.repeat(REPO_CMD_MAX + 1)) ?? '', /longer than/);
});

test('changeCard: only the first option applies, and only while what it replaces is as shown', () => {
  const ask = { items: [setup({ from: 'old' })] };
  assert.equal(changeAnswer(ask, 'Save', 'Save', () => 'old'), 'apply');
  assert.equal(changeAnswer(ask, 'Cancel', 'Save', () => 'old'), 'declined');
  assert.equal(changeAnswer(ask, 'Save', 'Save', () => 'newer'), 'changed');
  assert.equal(changeAnswer(ask, 'Save', 'Save', () => undefined), 'changed');
  assert.equal(changeAnswer({ items: [] }, 'Save', 'Save', () => undefined), 'changed');
  assert.match(changeHeard('Save', 'changed'), /not done/);
  assert.match(changeHeard('Save', 'applied', 'boom'), /not done: boom/);
});

test('changeCard: Away never answers it, whatever is known', () => {
  const x = { limited: false, botPlan: false } as unknown as AwayInput;
  assert.equal(awayVerdict(card({ items: [setup()] }) as never, x).kind, 'wait');
});

test('changeCard: no deadline, no edit, no close and no words passed on answer it', () => {
  const d = card({ items: [setup()] });
  assert.match(JSON.stringify(deadlineFrom({ deadline_minutes: 10 }, d as never, 0)), /own press only/);
  assert.match(cardRefusal(d, 'd1', true) ?? '', /withdraw it/);
  assert.equal(cardRefusal(d, 'd1'), null);
  assert.match(closeRefusal(d, 'd1') ?? '', /own press/);
  assert.equal(cardForReply([d as never], 'm1', 'Save'), null);
  assert.equal(cardForReply([{ ...d, change: null } as never], 'm1', 'Save'), 'd1');
});

test('changeCard: words written with the press hold it back', () => {
  const d = card({ items: [setup()] });
  assert.equal(heldByWords(d, 'Save', 'but use pnpm'), true);
  assert.equal(heldByWords(d, 'Save', ''), false);
});

test('changeCard: a system notification has no buttons for it, and it is no decision to remember', () => {
  const d = card({ items: [setup()] });
  assert.deepEqual(notifyActions(d), []);
  assert.equal(worthRemembering({ ...d, title: 'Save the setup of demo?', answer: 'Save' } as never), false);
});

test('changeCard: on the phone it has its button only under the whole command', () => {
  const short = card({ items: [setup()] });
  const buttons = (d: typeof short) => offersAnswers(decisionNews(d, remoteChoices(say, d)) as never, { buttons: true, level: 'summary' });
  assert.equal(buttons(short), true);
  const long = card({ items: [setup({ to: `echo ${'a'.repeat(3900)}` })] });
  assert.equal(buttons(long), false);
  assert.equal(wordsRunScript(short, 'Save'), true);
  assert.equal(wordsRunScript(short, 'Cancel'), false);
});
