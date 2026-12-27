// The recall tool, one for the Dispatcher and for Workers on Claude Code and Codex (T-0670): it searches memory for words
// and opens the memory files the index in a prompt names.
import { z } from 'zod';
import { readMemory, searchMemory } from '../memory';
import { memoryTexts } from '../memoryFiles';
import { searchClaudeMemory } from '../claudeContext';
import { fitNewest } from '../../shared/memoryBudget';
import { fileLine } from '../../shared/memoryTopics';

/** `where`: what the search covers beside IDE memory, for this agent. */
export const recallAbout = (where: string) => `Open memory files with files, or search memory with query. files: the ones the memory index in your instructions names, before the work their line is about. query: ${where}`;

const QUERY = 'Words to search for.';
export const RECALL_FILES_MAX = 6;
const FILES = `Memory files to open, as the index names them ("preferences/ui.md"); a folder ("repos/app/", or "/" for all) lists its files. At most ${RECALL_FILES_MAX}.`;

export const RECALL_SHAPE = {
  query: z.string().optional().describe(QUERY),
  files: z.array(z.string()).max(RECALL_FILES_MAX).optional().describe(FILES),
};
/** The same for a Codex tool. */
export const RECALL_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: { query: { type: 'string', description: QUERY }, files: { type: 'array', items: { type: 'string' }, maxItems: RECALL_FILES_MAX, description: FILES } },
};

export interface RecallAsk { query?: unknown; files?: unknown }

/** Characters of one opened file: notes and hand-made files have no limit of their own. */
const FILE_MAX = 12_000;

/** A file's text, a folder's list, or why neither; with the path as it was read. */
function opened(raw: string): string {
  const rel = raw.trim().replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/:\d+$/, '');
  if (/^(?:tasks|decisions)(?:\/|$)/i.test(rel)) return `${rel}: past records are not opened as files. Search them with query.`;
  if (rel === '' || rel.endsWith('/') || !/\.md$/i.test(rel)) {
    const dir = rel && !rel.endsWith('/') ? `${rel}/` : rel;
    const list = memoryTexts().filter((f) => f.rel.startsWith(dir) && f.text).map(fileLine);
    return list.length ? `Files in ${dir || 'memory'}:\n${list.join('\n')}` : `${raw}: no such file or folder. "/" lists all.`;
  }
  try {
    if (/(?:^|\/)\./.test(rel)) throw new Error('hidden');
    return `${rel}:\n${fitNewest(readMemory(rel), FILE_MAX, rel)}`;
  } catch {
    return `${rel}: no such memory file. "/" lists all.`;
  }
}

/** What recall answers. `claudeDirs`: the Claude Code memory folders this agent may search too. */
export function recall(a: RecallAsk, claudeDirs: string[], limit: number): string {
  const files = (Array.isArray(a.files) ? a.files : []).filter((x): x is string => typeof x === 'string').slice(0, RECALL_FILES_MAX);
  const query = typeof a.query === 'string' ? a.query.trim() : '';
  if (!files.length && !query) return 'Give files to open, or a query to search for.';
  const parts = files.map(opened);
  if (query) {
    const lines = [
      ...searchMemory(query, limit).map((h) => `[ide] ${h.path}:${h.line} ${h.text}`),
      ...(claudeDirs.length ? searchClaudeMemory(query, claudeDirs, 8).map((h) => `[claude] ${h.file}:${h.line} ${h.text}`) : []),
    ];
    parts.push(lines.length ? lines.join('\n') : 'Nothing relevant in memory.');
  }
  return parts.join('\n\n');
}
