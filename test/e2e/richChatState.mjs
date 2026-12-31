// A stored state for the flows of the chat's cards and buttons (T-0688, richChat.e2e.mjs): several tasks of one turn, tasks
// after a decision answer, a Worker with a later task, an archived Worker, and answers with lists. All made up.
import os from 'node:os';

const LONG = 'Moves the figure beside the clock and keeps the rest of the bar as it is today. ';

/**
 * Messages with chips beside brackets, marks and Korean particles (T-0851): in a sentence, bold, a list, a titled list,
 * a table and the user's own bubble. W-04 has its step beside it.
 */
export const CHIP_LINES = [
  ['dispatcher', '나머지 규칙(T-0001)은 13:29에 끝났고, 지금 앱이 main에 합치기 전에 시험을 돌리고 있어요. 이게 통과해서 병합되면 전체 마무리(T-0005)가 저절로 시작돼요. 스토리 소재("T-0002")는 그다음이에요, 지금은 W-04가 하는 플레이 점검과 마무리(T-0003, 6단계 중 4단계 완료)를 기다려요.\n\n어떤 task (W-04) 그리고 맡은 Worker(W-04)에서는 **굵은 글(W-04)**, (**W-04**), (**T-0001**).'],
  ['dispatcher', '두 작업을 큐에 다시 넣었어요.\n\n- **전체 마무리(T-0005)**: 나머지 규칙(T-0001)이 병합되면 시작해요. 캐릭터 화면 작업에서 남은 것도 함께 넣었어요\n- **스토리 소재 6개 제안(T-0002)**: 전체 마무리가 병합되면 시작해요\n- **플레이 점검(W-04)**: 하는 중'],
  ['dispatcher', '- 목록 안의 작업(T-0001), 그리고 이어서 하는 Worker(W-04)를 함께 적은 긴 항목이에요\n- 짧은 항목(W-04).\n\n| 작업 | 맡은 Worker | 설명 |\n|---|---|---|\n| 전체마무리작업(T-0005) | 플레이점검담당(W-04)이 | 나머지 규칙(T-0001)이 병합되면 시작하고, 캐릭터 화면 작업에서 남은 것도 함께 넣었어요 |'],
  ['user', '전체 마무리(T-0005)랑 스토리 작업(T-0002)을 큐에 다시 넣어 주세요'],
];

/**
 * `filler`: how many plain messages stand before the rest. `quoted`: how many stand between it and a reply to a scope.
 * `more`: messages after the rest, as [kind, text].
 */
export function richState(filler = 0, quoted = null, more = []) {
  const at = (min) => new Date(Date.now() - min * 60_000).toISOString();
  const worker = (id, title, taskIds, status = 'idle') => ({ id, title, model: 'opus', accountId: null, sessionId: null, cwd: os.tmpdir(), repo: 'demo', status, statusText: '', contextTokens: 0, taskIds, createdAt: at(300), lastActiveAt: at(5), knowledge: '' });
  const steps = (done, all) => Array.from({ length: all }, (_, i) => ({ title: `Part ${i + 1}`, doneAt: i < done ? at(30) : null }));
  const task = (n, title, workerId, status, start, more = {}) => ({ id: `T-000${n}`, title, prompt: 'Do it.', kind: 'code', repo: 'demo', workerId, status, steps: [], branch: null, prUrl: null, prState: null, summary: null, files: [], createdAt: at(start), startedAt: at(start), updatedAt: at(5), finishedAt: status === 'done' || status === 'failed' ? at(start - 10) : null, reviewSyncedAt: null, seenCommentIds: [], afterTaskId: null, scope: null, ...more });
  const scope = (target, change, keep) => ({ target, change, keep });
  const line = (s) => `Target ${s.target} · Change ${s.change}${s.keep ? ` · Keep ${s.keep}` : ''}`;
  const tasks = [
    task(1, 'Show memory in the chip', 'W-01', 'done', 200, { scope: scope('the top bar', 'a memory figure in the resource chip', 'the other chips'), steps: steps(3, 3) }),
    task(2, 'Tidy the settings', 'W-02', 'failed', 199, { scope: scope('the Settings screen', 'the order of its sections', '') }),
    task(3, 'Fix the chip spacing', 'W-01', 'paused', 100, { scope: scope('the resource chip', 'its margin and padding', 'other screens'), steps: steps(1, 3) }),
    task(4, 'Old report', 'W-03', 'done', 250),
    task(5, 'Write the notes', 'W-04', 'paused', 99, { steps: steps(2, 4) }),
  ];
  const of = (n) => line(tasks[n - 1].scope);
  let n = 0;
  const c = (kind, min, text, more = {}) => ({ id: `c${++n}`, ts: at(min), kind, text, ...more });
  const hand = (ref, w, min) => c('event', min, `Gave ${ref} to ${w}`, { sub: 'handout', ref });
  const fill = Array.from({ length: filler }, (_, i) => (i % 4 === 0 ? c('user', 290, `Question ${i}: what about the bar?`)
    : i % 4 === 1 ? c('dispatcher', 290, `Answer ${i}. ${LONG}\n\n- **Bar:** ${LONG}\n- **Chip:** \`chip.ts\` changes\n\nW-0${(i % 3) + 1} has it.`)
    : i % 4 === 2 ? c('dispatcher', 290, `${LONG.repeat(2)}\n\n\`\`\`ts\nconst n = ${i};\n\`\`\``)
    : c('event', 290, `Checked the branch ${i}`)));
  const chat = [
    ...fill,
    c('user', 201, 'Do both, please'),
    c('dispatcher', 200, of(1)), hand('T-0001', 'W-01', 200),
    c('dispatcher', 199, of(2)), hand('T-0002', 'W-02', 199),
    c('dispatcher', 198, 'W-01 takes the chip and W-02 the settings. W-03 did the report before; W-77 is not one.'),
    c('decision', 101, 'Fix the spacing too → Yes'),
    c('dispatcher', 100, of(3)), hand('T-0003', 'W-01', 100), hand('T-0005', 'W-04', 99),
    c('dispatcher', 98, 'W-01 goes on with the spacing and W-04 writes it up.\n\n> W-01 in a quote\n\nRun `W-01` or see [W-01](https://example.com/W-01).'),
    c('user', 50, 'Where are they?'),
    c('dispatcher', 49, 'Three things:\n\n- **Chip:** the figure shows beside the clock, and the rest of the bar stays as it is\n- **Settings that take long to name:** failed on the order of the sections\n- **Report:** done'),
    c('dispatcher', 48, 'In order:\n\n3. **First:** the spacing\n4. **Second:** the notes'),
    c('dispatcher', 47, '- **Chip:** has a title\n- this one has none\n  - **Inner:** a\n  - **Other:** b'),
  ];
  for (const [kind, text] of more) chat.push(c(kind, 46, text));
  if (quoted !== null) chat.push(...Array.from({ length: quoted }, (_, i) => c('dispatcher', 46, `Note ${i}. ${LONG}`)), c('user', 45, `[Reply to Dispatcher]
> ${of(2)}

In this order?`));
  return {
    version: 1, counters: { task: 5, worker: 4 }, tasks, chat,
    workers: [worker('W-01', 'Bar work', ['T-0001', 'T-0003']), worker('W-02', 'Settings work', ['T-0002']), worker('W-03', 'Old work', ['T-0004'], 'archived'), worker('W-04', 'Notes', ['T-0005'])],
  };
}
