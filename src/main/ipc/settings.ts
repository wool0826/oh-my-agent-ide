import fs from 'node:fs';
import path from 'node:path';
import { ASSIGN_MODES, type AssignMode } from '../../shared/accountPause';
import { app, clipboard, dialog } from 'electron';
import { handle, type IpcContext } from './handle';
import { initSettingsSave, saveSettingsPatch } from '../settingsSave';
import { accounts } from '../accounts';
import { dispatcher } from '../agents/dispatcher';
import { uiValues } from '../uiValues';
import { soundData, SOUND_EXTS } from '../notify';
import { claudeHome, ruleFiles } from '../claudeContext';
import { listModels } from '../models';
import { runPreflight } from '../preflight';
import { exportDiagnostics } from '../diagnostics';
import { fakeMode } from '../fake';
import { e2eOpened } from './e2e';
import type { AccountPlan, ClaudeInfo, SettingsView } from '../../shared/types';
import { THEME_FILE_MAX } from '../../shared/vsTheme';
import { EDIT_CMDS, type EditCmd } from '../../shared/editMenu';
import { importPack, listPacks, removePack } from '../mascots';
import { e2eMascot } from './e2e';

/** Settings, accounts, models, the checks of this computer and the diagnostics report. */
export function registerSettingsIpc(ctx: IpcContext) {
  handle('preflight:run', async () => { const r = await runPreflight(); ctx.pushState(); return r; });
  handle('diag:export', () => exportDiagnostics(ctx.win()));
  // The page zoomed: the window's buttons take the strip's new height (windowButtons).
  handle('window:zoom', () => ctx.applyTheme());
  // The main process's clipboard: it takes text without the window being focused, unlike navigator.clipboard.
  handle('clipboard:write', async (text: string) => { await clipboard.writeText(String(text)); });
  // Cut, copy or paste in the field with the focus, for a field's right-click menu (shared/editMenu.ts).
  handle('edit:do', (cmd: EditCmd) => { if (EDIT_CMDS.includes(cmd)) ctx.win()?.webContents[cmd](); });
  // Saved, and what follows from it done, as for the Dispatcher's app_settings (main/settingsSave.ts).
  initSettingsSave({ ...ctx, refreshContext: () => dispatcher.refreshContext() });
  // With the number of the last state sent: the ones after it have what was saved (shared/settingsSaves.ts).
  handle('settings:save', (patch: Partial<SettingsView>) => ({ ...saveSettingsPatch(patch), seq: ctx.sender.last }));
  // The UI values (T-0760): a draft with the page's panel widths, the change on trial kept, the last change undone, all reset.
  handle('ui:apply', (draft: unknown, widths: { side: number; ins: number }) => uiValues.apply(draft, { side: Number(widths?.side), ins: Number(widths?.ins) }));
  handle('ui:keep', () => uiValues.keep());
  handle('ui:revert', () => uiValues.revert());
  handle('ui:reset', () => uiValues.resetAll());
  handle('settings:pickHome', async () => {
    const r = await dialog.showOpenDialog(ctx.win()!, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('sound:pick', async () => {
    const r = await dialog.showOpenDialog(ctx.win()!, { properties: ['openFile'], filters: [{ name: 'Audio', extensions: SOUND_EXTS }] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('sound:data', (file: string) => soundData(file));
  // Mascot packs (T-0435): a zip, or a folder picked by its mascot.json (one dialog cannot take both a file and a folder).
  handle('mascot:list', () => listPacks());
  handle('mascot:pick', async () => {
    if (e2eMascot.pick !== null) { const f = e2eMascot.pick; e2eMascot.pick = null; return f; }
    const r = await dialog.showOpenDialog(ctx.win()!, { properties: ['openFile'], filters: [{ name: 'Mascot pack', extensions: ['zip', 'json'] }] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('mascot:import', (src: string, replace?: boolean) => importPack(String(src), !!replace));
  handle('mascot:remove', (id: string) => removePack(String(id)));
  // A custom theme as a VS Code theme file (shared/vsTheme.ts writes the text). The path, or null when cancelled.
  handle('theme:export', async (name: string, text: string) => {
    if (typeof text !== 'string' || text.length > THEME_FILE_MAX) return null;
    const file = `${path.basename(String(name)).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'theme'}-color-theme.json`;
    if (fakeMode()) { e2eOpened.push(['theme:export', file]); return file; }
    const opts = { defaultPath: path.join(app.getPath('downloads'), file), filters: [{ name: 'VS Code theme', extensions: ['json'] }] };
    const r = ctx.win() ? await dialog.showSaveDialog(ctx.win()!, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, String(text), 'utf8');
    return r.filePath;
  });
  handle('account:add', (label: string, kind: 'token' | 'login', token: string, plan?: AccountPlan) => accounts.add(label, kind, token, plan));
  handle('account:addChatgpt', async (label: string) => { const id = await accounts.addChatgpt(label); void listModels(0).then(ctx.pushState); return id; });
  // Ollama servers (T-0365): checked before they are added; a test by address (the add form) or by account (its menu).
  handle('account:addOllama', async (label: string, url: string, key: string) => {
    const id = await accounts.addOllama(String(label ?? ''), String(url ?? ''), String(key ?? ''));
    void listModels(0).then(ctx.pushState);
    return id;
  });
  handle('account:testOllama', async (target: { id?: unknown; url?: unknown; key?: unknown }) => {
    const r = typeof target?.id === 'string' ? await accounts.testOllama({ id: target.id }) : await accounts.testOllama({ url: String(target?.url ?? ''), key: String(target?.key ?? '') });
    void listModels(60_000).then(ctx.pushState);
    return r;
  });
  handle('account:remove', (id: string) => accounts.remove(id));
  handle('account:rename', (id: string, label: string) => accounts.rename(id, label));
  handle('account:permit', (id: string, permit: string) => accounts.setPermit(id, permit));
  handle('account:plan', (id: string, plan: AccountPlan) => accounts.setPlan(id, plan));
  // A value that is not a choice of the switch changes nothing (it must not switch an account back on).
  handle('account:assign', (id: string, mode: string) => { if (ASSIGN_MODES.includes(mode as AssignMode)) accounts.setAssign(id, mode as AssignMode); });
  handle('account:resumeAll', () => accounts.resumeAll());
  // A round of reading usage now (Settings' account menu, the popover's button). Accounts the server asked to wait are skipped.
  handle('usage:refresh', () => accounts.refreshAll());
  // Settings > Models asks for a fresh list (at most a minute old), its Refresh button for a new one;
  // other callers take one up to 6 hours old.
  handle('models:list', (mode: 'cached' | 'fresh' | 'now') => listModels(mode === 'now' ? 0 : mode === 'fresh' ? 60_000 : 6 * 3600_000));
  handle('claude:info', (): ClaudeInfo => ({ home: claudeHome(), rules: ruleFiles(), memoryHome: path.join(claudeHome(), 'projects') }));
}
