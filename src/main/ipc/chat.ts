import { nativeTheme, shell } from 'electron';
import { handle, listen, type IpcContext } from './handle';
import { e2eOpened } from './e2e';
import { fakeMode } from '../fake';
import { loadSettings } from '../settings';
import { store } from '../store';
import { bookmarks, removeMark, toggleMark } from '../bookmarks';
import { dispatcher } from '../agents/dispatcher';
import { away } from '../away';
import { closeQuick } from '../quick';
import { t } from '../i18n';
import { PAGE } from '../../shared/paging';
import { cleanPreset } from '../../shared/preset';
import { cleanScreen } from '../../shared/requestScope';
import { activeTheme, paletteCss } from '../../shared/themes';
import { uiValuesCss } from '../../shared/uiValues';
import { osDictation } from '../../shared/voice';
import { mentionIndex } from '../mentions';
import { listSkills, skillKnown } from '../skills';
import { voice } from '../voice';
import { cancelCorrection, correctSpoken } from '../voice/correct';

/** The chat with the Dispatcher, the quick message box and the state the window reads. */
export function registerChatIpc(ctx: IpcContext) {
  handle('state', () => ctx.snapshot());
  // The whole state, numbered: the window asks for it when it loads and when it missed a message.
  handle('state:full', () => ctx.sender.full(ctx.snapshot()));
  handle('chat:send', (text: string, files?: string[], replyTo?: string | null, preset?: unknown, screen?: unknown) => {
    // A skill chip names a skill some folder has now (main/skills.ts); the folders are read only when there are chips.
    const skills = (preset as { skills?: unknown } | null)?.skills;
    const known = Array.isArray(skills) && skills.length ? skillKnown(listSkills()) : () => false;
    away.userHere();
    return dispatcher.send(text, files ?? [], typeof replyTo === 'string' ? replyTo : null, 'desktop', cleanPreset(preset, known), null, '', cleanScreen(screen));
  });
  // A press on a suggested reply (T-0871): false when its buttons are no longer open.
  handle('chat:suggested', (id: string, n: number) => {
    away.userHere();
    return dispatcher.pressReply(String(id), Number(n));
  });
  handle('chat:stop',() => dispatcher.stop());
  // Bookmarks (decision 322): the list, and adding or taking one off; each answers with the list as it is now.
  handle('bookmarks:list', () => bookmarks());
  handle('bookmarks:toggle', (b: unknown) => toggleMark(b));
  handle('bookmarks:remove', (id: string) => removeMark(String(id ?? '')));
  // The composers' prompt history (decision 1B): kept in main, read when Up opens it.
  handle('history:list', (key: string) => store.sentPrompts(String(key)));
  handle('history:add', (key: string, text: string) => store.addSentPrompt(String(key), String(text ?? '')));
  // The repositories' files for "@" (decision 7C).
  handle('mention:index', (opts?: { wait?: unknown; retry?: unknown; have?: unknown }) =>
    mentionIndex({ wait: opts?.wait === true, retry: opts?.retry === true, have: typeof opts?.have === 'number' ? opts.have : undefined }));
  // The quick message box: its texts, a send (the same as typing in the chat) and putting it away.
  // The theme as the main window has it: its base look and the palette over it (shared/themes.ts).
  const look = () => activeTheme(loadSettings(), nativeTheme.shouldUseDarkColors, loadSettings().customThemes);
  handle('quick:text', () => ({ ph: t('quick.ph'), sent: t('quick.sent'), files: t('quick.files'), send: t('send'), lang: loadSettings().language, theme: look().look, palette: paletteCss(look()), values: uiValuesCss(loadSettings().uiValues), fontFamily: loadSettings().fontFamily, fontSize: loadSettings().fontSize, repos: store.data.repos.map((r) => r.name) }));
  handle('quick:send', (text: string, files?: string[]) => dispatcher.send(String(text), Array.isArray(files) ? files.map(String) : []));
  handle('quick:close', () => closeQuick());
  handle('dispatcher:compact', () => dispatcher.compact());
  handle('dispatcher:clear', () => dispatcher.clear());
  // With ids, only those items; without, the whole list.
  handle('chat:clear', (kind: 'result' | 'auto', ids?: string[]) => {
    const only = Array.isArray(ids) ? new Set(ids.map(String)) : null;
    const hit = (id: string) => !only || only.has(id);
    if (kind === 'auto') store.data.autoAnswers.forEach((a) => { if (hit(a.id)) a.cleared = true; });
    else store.data.chat.forEach((c) => { if ((c.kind === 'result' || c.kind === 'error') && hit(c.id)) c.cleared = true; });
    store.changed();
  });
  handle('chat:unclear', (kind: 'result' | 'auto', ids: string[]) => {
    const set = new Set(ids);
    if (kind === 'auto') store.data.autoAnswers.forEach((a) => { if (set.has(a.id)) a.cleared = false; });
    else store.data.chat.forEach((c) => { if (set.has(c.id)) c.cleared = false; });
    store.changed();
  });
  handle('search:text', (q: string) => store.searchText(String(q ?? '')));
  handle('chat:page', (before: string, limit?: number) => store.chatPage(before, Math.min(limit ?? PAGE.chat, 1000)));
  // Voice input (T-0202): the microphone's permission, a recording's sound as it comes and its text at the end.
  handle('voice:access', () => voice.access());
  handle('voice:privacy', () => voice.openPrivacy());
  // The system's dictation settings, where its language is (Settings › Voice with the system's dictation picked).
  handle('voice:os-settings', () => {
    const os = osDictation(process.platform);
    if (!os) return;
    if (fakeMode()) { e2eOpened.push(['open:external', os.settings]); return; }
    void shell.openExternal(os.settings);
  });
  handle('voice:ready', () => voice.ready());
  handle('voice:begin', () => voice.begin());
  listen('voice:pcm', (id: string, data: unknown) => voice.feed(String(id), data));
  handle('voice:end', (id: string) => voice.end(String(id)));
  handle('voice:cancel', (id: string) => voice.cancel(String(id)));
  handle('voice:correct', (text: string, box: string) => correctSpoken(String(text ?? ''), String(box ?? '')));
  handle('voice:correct-cancel', (box: string) => cancelCorrection(String(box ?? '')));
  handle('voice:model', () => voice.model());
  handle('voice:engine', (again?: boolean) => voice.engine(again === true));
  handle('voice:terms', () => voice.terms());
  handle('voice:download', () => voice.download());
  handle('voice:download-cancel', () => voice.cancelDownload());
}
