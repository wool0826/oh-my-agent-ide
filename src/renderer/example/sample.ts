// The fixed, made-up state the example screen draws (T-0760): one of each part a UI value changes. Its texts are sample
// data like a user's own, not words of the app, so they are here in both languages and not among the i18n keys.
import type { AppState, ChatItem, Task, Worker } from '../../shared/types';
import { ALLOW, ALLOW_TASK, DENY } from '../../shared/types';
import { defaultSettings } from '../../shared/settingsTable';

const KO = {
  ask1: '릴리스 노트를 정리해 주세요', did1: '0.7.0 릴리스 노트를 정리했어요.', ask2: '변경 기록도 갱신해 주세요', did2: '변경 기록을 갱신하고, README도 이어서 다듬을게요.',
  t1: '릴리스 노트 정리', t2: '변경 기록 갱신', t3: 'README 다듬기', where1: '릴리스 노트', what1: '0.7.0의 바뀐 점을 묶음별로 정리', where2: '변경 기록', what2: '0.7.0 항목 추가', where3: 'README', what3: '설치 순서와 화면 사진',
  w1: '문서 정리', w2: '변경 기록', w3: '합계 속도', long: '목록이 길 때 합계가 느리게 나와요. 원인을 찾아서 고치고, 고치기 전과 뒤의 시간을 표로 정리해 주세요. 화면에서 바뀌는 부분이 있으면 그것도 같이 알려 주세요.',
  answer: '합계는 목록을 그릴 때마다 처음부터 다시 계산하고 있었어요. 항목이 바뀔 때만 계산하도록 고쳤고, 숨긴 항목은 미리 걸러서 두 번 돌지 않아요. 항목 2,000개에서 그리는 시간이 48ms에서 6ms로 줄었어요.',
  li1: '계산은 한 곳에서만 하고, 목록과 요약이 같은 값을 써요.', li2: '숨긴 항목은 합계에서 빠져요. 화면에 보이는 숫자는 그대로예요.', tests: '테스트 12개가 모두 통과했어요.',
  perm: '패키지 설치', what: '문서 검사 도구를 설치해요', why: '변경 기록의 링크를 검사해요', risk: 'node_modules에 파일이 생겨요', writing: '변경 기록을 쓰고 있어요',
  s1: '항목 모으기', s2: '링크 검사', s3: '문서 쓰기', memo: '배포는 금요일 오전',
};
const EN: typeof KO = {
  ask1: 'Tidy the release notes, please', did1: 'The 0.7.0 release notes are tidied up.', ask2: 'Update the change log too', did2: 'I will update the change log and go on with the README.',
  t1: 'Tidy the release notes', t2: 'Update the change log', t3: 'Polish the README', where1: 'the release notes', what1: 'the changes of 0.7.0 by group', where2: 'the change log', what2: 'an entry for 0.7.0', where3: 'the README', what3: 'the order of the setup and the pictures',
  w1: 'Documents', w2: 'Change log', w3: 'Faster totals', long: 'The total is slow to show when the list is long. Find out why, fix it, and put the times before and after in a table. If anything on the screen changes, tell me about that as well.',
  answer: 'The total was worked out from the start each time the list was drawn. It is now worked out only when an item changes, and hidden items are left out first, so the list is not gone through twice. With 2,000 items the time to draw went from 48 ms to 6 ms.',
  li1: 'It is worked out in one place, and the list and the summary use the same value.', li2: 'Hidden items are not in the total. The numbers on the screen stay as they were.', tests: 'All 12 tests pass.',
  perm: 'Install a package', what: 'Installs the document checker', why: 'It checks the links in the change log', risk: 'Adds files to node_modules', writing: 'Writing the change log',
  s1: 'Collect the entries', s2: 'Check the links', s3: 'Write it up', memo: 'Release on Friday morning',
};

const CODE = `export function total(items: Item[]) {
  return items
    .filter((item) => !item.hidden)
    .reduce((sum, item) => sum + item.price * item.count, 0);
}`;

export function sampleState(language: AppState['settings']['language'], platform: string): AppState {
  const x = language === 'ko' ? KO : EN, repo = 'demo';
  const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const worker = (id: string, title: string, status: Worker['status'], taskIds: string[], more: Partial<Worker> = {}): Worker => ({
    id, title, model: 'claude-opus-5-5', accountId: null, sessionId: null, cwd: '', repo, status, statusText: '', contextTokens: 48_000, taskIds, createdAt: at(300), lastActiveAt: at(3), knowledge: '', ...more,
  });
  const task = (n: number, title: string, workerId: string | null, status: Task['status'], scope: [string, string], more: Partial<Task> = {}): Task => ({
    id: `T-000${n}`, title, prompt: title, kind: 'code', repo, workerId, status, branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: at(60), updatedAt: at(3), startedAt: at(60), finishedAt: null,
    reviewSyncedAt: null, seenCommentIds: [], steps: null, scope: { target: scope[0], change: scope[1], keep: '' }, ...more,
  });
  const step = (title: string, done: boolean) => ({ title, doneAt: done ? at(5) : null });
  const say = (id: string, kind: ChatItem['kind'], min: number, text: string, more: Partial<ChatItem> = {}): ChatItem => ({ id, ts: at(min), kind, text, ...more });
  const hand = (n: number, to: string, min: number) => say(`ex-h${n}`, 'event', min, `Gave T-000${n} to ${to}`, { sub: 'handout', ref: `T-000${n}` });
  const of = (key: string, name: string) => ({ request: { key, name } });
  return {
    ready: true, cores: 8, setupNeeded: false, settings: { ...defaultSettings({ platform, cores: 8, home: '' }), language },
    accounts: [], usageClock: { checkedAt: null, nextAt: null, running: false },
    repos: [{ name: repo, url: '', path: '', description: '', defaultBranch: 'main', addedAt: at(9000) }],
    workers: [worker('W-01', x.w1, 'idle', ['T-0001']), worker('W-02', x.w2, 'waiting', ['T-0002'], { statusText: x.writing }), worker('W-03', x.w3, 'idle', ['T-0004'])],
    tasks: [
      task(1, x.t1, 'W-01', 'done', [x.where1, x.what1], { ...of('ex-1', x.ask1), summary: x.did1, finishedAt: at(40), steps: [step(x.s1, true), step(x.s3, true)] }),
      task(2, x.t2, 'W-02', 'running', [x.where2, x.what2], { ...of('ex-2', x.ask2), steps: [step(x.s1, true), step(x.s2, false), step(x.s3, false)] }),
      task(3, x.t3, null, 'queued', [x.where3, x.what3], { ...of('ex-2', x.ask2), startedAt: null, held: true, queuedSince: at(20) }),
      task(4, x.w3, 'W-03', 'done', [x.w3, x.li1], { summary: x.tests, finishedAt: at(8) }),
    ],
    openTasks: { 'W-02': 'T-0002' },
    mergeQueue: [], mergePolicy: [], autoAnswers: [], memorySuggestions: [], skillOffers: [], automations: [], bots: [], scripts: [], afterMerge: {}, appBehind: null, runs: [],
    decisions: [{
      id: 'ex-d', source: 'permission', workerId: 'W-02', taskId: 'T-0002', title: x.perm, detail: x.what, code: 'npm install --save-dev markdown-link-check',
      options: [{ label: ALLOW }, { label: ALLOW_TASK }, { label: DENY }],
      questionKey: null, status: 'pending', answer: null, createdAt: at(2), answeredAt: null, brief: { what: x.what, why: x.why, risk: x.risk },
    }],
    chat: [
      say('ex-1', 'user', 60, x.ask1), hand(1, 'W-01', 59), say('ex-a1', 'dispatcher', 40, x.did1),
      say('ex-2', 'user', 21, x.ask2), hand(2, 'W-02', 20), hand(3, '', 20), say('ex-a2', 'dispatcher', 19, x.did2),
      say('ex-long', 'user', 12, x.long),
      say('ex-a3', 'dispatcher', 8, `${x.answer}\n\n- ${x.li1}\n- ${x.li2}\n\n\`\`\`ts\n${CODE}\n\`\`\`\n\n${x.tests}`),
    ],
    results: [say('ex-r1', 'result', 40, x.did1, { ref: 'T-0001' }), say('ex-r4', 'result', 8, x.tests, { ref: 'T-0004' })],
    memos: [{ id: 'ex-m', text: x.memo, shared: false, createdAt: at(200), updatedAt: at(200) }],
    memorySync: { remote: false, state: 'off', at: null, error: null, pulled: 0, pushed: 0, pending: 0 },
    dispatcher: { busy: false, contextTokens: 62_000, accountId: null, statusText: '', spend: null },
  };
}
