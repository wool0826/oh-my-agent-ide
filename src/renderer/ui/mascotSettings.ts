// Settings › Display: the Mascot group and its Packs list (T-0435, plan T-0432 §5). The rows use the markup of the
// custom themes list; import, remove and replace go to main (ipc/settings.ts, main/mascots.ts).
import { BUILTIN_PACK, MASCOT_SIZES, PACK_LIMITS, cleanMascotSettings, type ImportResult, type MascotIssue } from '../../shared/mascot';
import type { Key } from '../../shared/i18n';
import type { SettingsView } from '../../shared/types';
import { S, call, ddTrigger, errLine, esc, iconButton, sym, t, ui } from './core';
import { closePop, openPop, pop } from './controls';
import { loadMascotPacks, mascotPacks } from './mascot';
import { checkAnimated } from './mascotAnim';
import { openSettings, saveSettingsNow } from './settings';

/** What the Packs list shows besides the packs: the last import's errors, a pack waiting to be replaced, a removal. */
const ms = { err: [] as string[], exists: null as { id: string; src: string } | null, del: '', busy: false };

type Row = (label: string, forId: string, control: string) => string;
type Grp = (rows: string, cap?: string, attrs?: string) => string;
type Seg = (id: string, value: string, opts: { value: string; label: string }[], label: string) => string;

const issueText = (i: MascotIssue) => t(`mascot.e.${i.code}` as Key, { file: i.file ?? '', ...i.vars });

const btn = (action: string, icon: string, label: string, id = '') =>
  iconButton(action, icon, label, { cls: 'btn btn-icon btn-sm', attrs: id ? ` data-id="${esc(id)}"` : '' });

/** The Mascot group (on, pack, size, motion) and the Packs list. */
export function mascotGroups(row: Row, grp: Grp, sw: (id: string, on: boolean) => string, seg: Seg, st: SettingsView) {
  const packs = mascotPacks();
  if (!packs) void loadMascotPacks().then(() => { if (ui.settingsShown) openSettings(); });
  const cur = packs?.find((p) => p.id === st.mascotPack && p.manifest) ?? packs?.find((p) => p.id === BUILTIN_PACK);
  const face = `<span>${esc(cur?.name ?? st.mascotPack)}</span>`;
  const main = grp(`
      ${row(t('mascot.on'), 'set-msc', sw('set-msc', st.mascot))}
      ${row(t('mascot.pack'), 'set-mpack', `<span class="dd"><input type="hidden" id="set-mpack" value="${esc(st.mascotPack)}">${ddTrigger(face, t('mascot.pack'), { attrs: ' data-dd="set-mpack" data-pick="mascot"' })}</span>`)}
      ${row(t('mascot.roam'), 'set-mroam', sw('set-mroam', st.mascotRoam))}
      ${row(t('mascot.size'), 'set-msize', seg('set-msize', st.mascotSize, (Object.keys(MASCOT_SIZES) as (keyof typeof MASCOT_SIZES)[]).map((x) => ({ value: x, label: x.toUpperCase() })), t('mascot.size')))}
      ${row(t('mascot.motion'), 'set-mmotion', seg('set-mmotion', st.mascotMotion, (['full', 'calm', 'still'] as const).map((x) => ({ value: x, label: t(`mascot.motion.${x}`) })), t('mascot.motion')))}`);
  const rows = (packs ?? []).map((p) => {
    const acts = p.builtin ? '' : ms.del === p.id
      ? `<button type="button" class="btn btn-sm btn-danger" data-action="msc-del-yes" data-id="${esc(p.id)}">${sym('s-trash')}${esc(t('mascot.remove'))}</button>${btn('msc-del-no', 's-x', t('cancel'))}`
      : btn('msc-del', 's-trash', t('mascot.remove'), p.id);
    const bad = p.manifest ? '' : errLine(esc(p.issues.filter((i) => !i.warn).slice(0, 1).map(issueText).join('')), 'msc-bad', '', false);
    return `<div class="srow tc-row${p.id === cur?.id ? ' on' : ''}" data-id="${esc(p.id)}"><span class="lbl">${esc(p.name)}</span>${p.builtin ? `<span class="pill">${esc(t('mascot.builtin'))}</span>` : ''}<span class="tc-act">${acts}</span></div>${bad}`;
  }).join('');
  const ask = ms.exists
    ? `<div class="srow tc-row" id="msc-exists"><span class="lbl">${esc(t('mascot.exists', { id: ms.exists.id }))}</span><span class="tc-act"><button type="button" class="btn btn-sm btn-danger" data-action="msc-replace">${sym('s-import')}${esc(t('mascot.replace'))}</button>${btn('msc-keep', 's-x', t('cancel'))}</span></div>`
    : '';
  const errs = ms.err.length ? errLine(ms.err.map(esc).join('<br>'), 'msc-err') : '';
  const n = packs ? packs.filter((p) => !p.builtin).length : 0;
  const cap = `${esc(t('mascot.packs'))} <small>${n} / ${PACK_LIMITS.packs}</small><button type="button" class="btn btn-sm te-imp" data-action="msc-import">${sym('s-import')}${esc(t('mascot.import'))}</button>`;
  return main + grp(rows + ask + errs, cap, ' id="msc-group"');
}

/** The form's mascot fields, cleaned the way main cleans them. */
export function readMascotForm() {
  const v = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value;
  return cleanMascotSettings({
    mascot: (document.getElementById('set-msc') as HTMLInputElement | null)?.checked ?? S?.settings.mascot,
    mascotPack: v('set-mpack') ?? S?.settings.mascotPack,
    mascotRoam: (document.getElementById('set-mroam') as HTMLInputElement | null)?.checked ?? S?.settings.mascotRoam,
    mascotSize: v('set-msize') ?? S?.settings.mascotSize,
    mascotMotion: v('set-mmotion') ?? S?.settings.mascotMotion,
  });
}

/** Picks a pack and saves at once, like the theme list. */
async function choose(id: string) {
  const inp = document.getElementById('set-mpack') as HTMLInputElement | null;
  if (inp) inp.value = id;
  await saveSettingsNow();
  if (ui.settingsShown) openSettings();
}

export function openMascotPicker(btn: HTMLElement) {
  if (pop.owner === btn) { closePop(); return; }
  const inp = document.getElementById(btn.dataset.dd!) as HTMLInputElement | null;
  if (!inp) return;
  const items = (mascotPacks() ?? []).filter((p) => p.manifest).map((p) => ({ value: p.id, label: p.name }));
  openPop(btn, items, inp.value, (v) => { if (v !== inp.value) void choose(v); });
}

async function runImport(src: string | null | undefined, replace: boolean) {
  if (!src) return;
  const r = await call<ImportResult>('mascot:import', src, replace);
  if (!r) return;
  ms.err = [];
  ms.exists = null;
  if (r.ok) {
    await loadMascotPacks(true);
    // Main cannot decode WebP, APNG or GIF; the window checks them before the pack is kept.
    const p = mascotPacks()?.find((x) => x.id === r.id);
    const bad = p?.manifest ? await checkAnimated({ ...p, manifest: p.manifest }) : [];
    if (bad.length) {
      await call('mascot:remove', r.id);
      await loadMascotPacks(true);
      ms.err = bad.map(issueText);
      if (ui.settingsShown) openSettings();
      document.querySelector<HTMLElement>('#msc-group [data-action="msc-import"]')?.focus();
      return;
    }
    await choose(r.id);
    return;
  }
  if ('exists' in r) ms.exists = { id: r.exists, src };
  else ms.err = r.issues.filter((i) => !i.warn).map(issueText);
  if (ui.settingsShown) openSettings();
  document.querySelector<HTMLElement>(ms.exists ? '#msc-exists [data-action="msc-replace"]' : '#msc-group [data-action="msc-import"]')?.focus();
}

/** The Packs list's buttons; true when the action was one of them. */
export async function mascotAction(a: string, el: HTMLElement) {
  if (!a.startsWith('msc-')) return false;
  // One import or removal at a time: a second press while a big zip is read would race the first one's result.
  if (ms.busy) return true;
  ms.busy = true;
  try { return await act(a, el); } finally { ms.busy = false; }
}

async function act(a: string, el: HTMLElement) {
  const id = el.dataset.id ?? '';
  switch (a) {
    case 'msc-import': await runImport(await call<string | null>('mascot:pick'), false); return true;
    case 'msc-replace': { const x = ms.exists; ms.exists = null; await runImport(x?.src, true); return true; }
    case 'msc-keep': ms.exists = null; openSettings(); return true;
    case 'msc-del': ms.del = id; openSettings(); document.querySelector<HTMLElement>('#msc-group [data-action="msc-del-yes"]')?.focus(); return true;
    case 'msc-del-no': ms.del = ''; openSettings(); return true;
    case 'msc-del-yes': {
      ms.del = '';
      await call('mascot:remove', id);
      await loadMascotPacks(true);
      if (S?.settings.mascotPack === id) await choose(BUILTIN_PACK);
      else openSettings();
      return true;
    }
  }
  return false;
}
