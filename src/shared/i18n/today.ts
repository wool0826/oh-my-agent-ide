// The Today view (T-0444): the sidebar's Today row and the day's digest in the main area. Merged in ../i18n.ts.

export const en = {
  'today.title': 'Today',
  'today.prev': 'Previous day',
  'today.next': 'Next day',
  'today.day': 'Day',
  'today.nTasks': '{n} {n|task|tasks}',
  'today.nPrs': '{n} {n|PR|PRs}',
  'today.done': '{n} done',
  'today.running': '{n} running',
  'today.merged': '{n} {n|PR|PRs} merged',
  'today.refresh': 'Summarize again',
  'today.summarizing': 'Summarizing',
  'today.none': 'No work on this day',
};

export const ko: Record<keyof typeof en, string> = {
  'today.title': '오늘',
  'today.prev': '이전 날',
  'today.next': '다음 날',
  'today.day': '날짜',
  'today.nTasks': '작업 {n}',
  'today.nPrs': 'PR {n}',
  'today.done': '완료 {n}',
  'today.running': '진행 중 {n}',
  'today.merged': '머지된 PR {n}',
  'today.refresh': '다시 요약',
  'today.summarizing': '요약 중',
  'today.none': '이날 한 작업이 없어요',
};
