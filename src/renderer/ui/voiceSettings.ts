// Settings › Voice (T-0202 part 5): voice input on or off, how its key works, the language, the speech model and its
// download, the engine and why it cannot run (T-0213), the correction pass, and the words Whisper is told. Where the
// system has dictation of its own, Method picks it instead (T-0218): only its key and a way to its settings show then.
import { imeKey } from '../../shared/ime';
import { cleanVoiceBy, osDictation, voiceBy, voiceKeyLabel, type VoiceBy } from '../../shared/voice';
import { faultText, type EngineView } from '../../shared/voiceEngine';
import { downloadText, sizeText, voiceModel, type VoiceModelView } from '../../shared/voiceModel';
import { cleanTerms, type VoiceTermsView } from '../../shared/voiceTerms';
import { esc, ide, isMac, S, sym, t, toast, tryCall, ui, switchHtml } from './core';
import { onVoiceModel } from './voice';

type Row = (label: string, forId: string, control: string, cls?: string) => string;
type Grp = (rows: string, cap?: string, attrs?: string) => string;
type Seg = (id: string, value: string, opts: { value: string; label: string }[], label: string) => string;

let model: VoiceModelView | null = null;
let terms: VoiceTermsView | null = null;
let engine: EngineView | null = null;
let checking = false;
let hooked = false;

const sw = (id: string, on: boolean) => switchHtml(on, ` id="${id}"`);
// Asked when drawn, not when the module loads (core's `ide` is not there yet then).
const os = () => osDictation(ide.platform);
/** The key that starts listening: the app's with Whisper, the system's with its dictation. */
const keyOf = (by: VoiceBy) => (by === 'os' ? os()?.key : null) ?? voiceKeyLabel(isMac);

export function voicePane(row: Row, grp: Grp, segc: Seg): string {
  const st = S!.settings;
  // Drawn before main said anything (Settings opened on this pane while open already): it asks now.
  if (!terms && ui.settingsShown) queueMicrotask(() => void loadVoicePane());
  const modes = [{ value: 'both', label: t('set.voiceBoth') }, { value: 'ptt', label: t('set.voiceHold') }, { value: 'toggle', label: t('set.voiceTap') }];
  const langs = [{ value: 'ko', label: '한국어' }, { value: 'en', label: 'English' }, { value: 'auto', label: t('set.voiceLangAuto') }];
  const bys = [{ value: 'whisper', label: t('set.voiceByWhisper') }, { value: 'os', label: t('set.voiceByOs') }];
  const by = voiceBy(st.voiceBy, ide.platform);
  // Every row stays in the page (the form reads them all, Method too where it is not offered, so the setting is kept);
  // the ones of the other method are hidden.
  const of = (b: VoiceBy) => ` data-vby="${b}"${by === b ? '' : ' hidden'}`;
  const only = (b: VoiceBy, html: string) => html.replace('<div class="srow', `<div${of(b)} class="srow`);
  const sys = t('set.voiceOsOpen');
  hookBy();
  return `${grp(`
      ${row(t('set.voiceOn'), 'set-von', sw('set-von', st.voiceOn))}
      ${row(t('set.voiceBy'), 'set-vby', segc('set-vby', cleanVoiceBy(st.voiceBy), bys, t('set.voiceBy')), 'wrap').replace('<div class="srow', `<div${os() ? '' : ' hidden'} class="srow`)}
      ${row(t('set.voiceKey'), 'set-vkey', `<span class="sval" id="set-vkey" tabindex="0">${esc(keyOf(by))}</span>`)}
      ${only('whisper', row(t('set.voiceMode'), 'set-vmode', segc('set-vmode', st.voiceMode, modes, t('set.voiceMode')), 'wrap'))}
      ${only('whisper', row(t('set.voiceLang'), 'set-vlang', segc('set-vlang', st.voiceLang, langs, t('set.voiceLang')), 'wrap'))}
      ${only('os', row(t('set.voiceLang'), 'set-voslang', `<span class="vmodel"><span class="sval" id="set-voslang" tabindex="0">${esc(t('set.voiceLangOs'))}</span><button class="btn btn-icon" data-action="voice-os-settings" aria-label="${esc(sys)}" data-tip="${esc(sys)}">${sym('s-external')}</button></span>`))}`)}${grp(`
      ${row(t('set.voiceModel'), 'set-vmodel', `<span class="vmodel" id="set-vmodel">${modelHtml()}</span>`)}
      ${row(t('set.voiceBin'), 'set-vbin', `<span class="vmodel" id="set-vbin">${engineHtml()}</span>`)}
      ${row(t('set.voiceFix'), 'set-vfix', sw('set-vfix', st.voiceCorrect))}`, t('set.voiceEngine'), of('whisper'))}${grp(`
      <div class="srow vterms"><label class="lbl" for="set-vterm">${t('set.voiceMine')}</label><span class="vchips" id="set-vmine">${mineHtml()}</span><input class="inp w" id="set-vterm" aria-label="${esc(t('set.voiceAdd'))}" placeholder="${esc(t('set.voiceAdd'))}" spellcheck="false" autocomplete="off"></div>
      <div class="srow vterms" id="set-vauto-row"${terms?.auto.length ? '' : ' hidden'}><span class="lbl">${t('set.voiceAuto')}</span><span class="vchips" id="set-vauto">${autoHtml()}</span></div>`, `${t('set.voiceTerms')} <small id="set-vtok">${tokHtml()}</small>`, of('whisper'))}`;
}

let byHooked = false;
/** A pick of the method shows its rows at once, in place (the pane is not drawn again for a saved setting). */
function hookBy() {
  if (byHooked) return;
  byHooked = true;
  document.addEventListener('change', (e) => {
    const inp = e.target as HTMLInputElement | null;
    if (inp?.id !== 'set-vby') return;
    const by = voiceBy(cleanVoiceBy(inp.value), ide.platform);
    for (const el of document.querySelectorAll<HTMLElement>('.pane[data-pane="voice"] [data-vby]')) el.hidden = el.dataset.vby !== by;
    const key = document.getElementById('set-vkey');
    if (key) key.textContent = keyOf(by);
  });
}

function modelHtml(): string {
  const m = model;
  const name = `<span class="sval">${esc(`${voiceModel(null).id.replace(/-q\d_\d$/, '')} · ${sizeText(voiceModel(null).bytes)}`)}</span>`;
  if (!m) return name;
  if (m.ready) return `${name}<span class="vok-tag">${sym('s-check')}${esc(t('set.voiceReady'))}</span>`;
  if (m.done !== null) {
    const pct = m.bytes > 0 ? Math.min(100, Math.floor((m.done / m.bytes) * 100)) : 0;
    return `<i class="vbar" role="progressbar" aria-label="${esc(t('voice.dl'))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" style="--p: ${pct}%"><b></b></i><span class="sval">${esc(downloadText(m.done, m.bytes))}</span><button class="btn btn-icon" data-action="voice-dlx" aria-label="${esc(t('voice.dlCancel'))}" data-tip="${esc(t('voice.dlCancel'))}">${sym('s-x')}</button>`;
  }
  const fail = m.failed ? `<span class="sval bad">${esc(t('voice.err.download'))}</span>` : name;
  return `${fail}<button class="btn btn-lg" data-action="voice-dl" aria-label="${esc(`${t('voice.dl')} · ${sizeText(m.bytes)}`)}" data-tip="${esc(t('voice.dl'))}">${sym('s-down')}${esc(sizeText(m.bytes))}</button>`;
}

/** The engine: its version when it runs, else why not (a short value) and ↻ to look again. */
function engineHtml(): string {
  const e = engine;
  if (!e) return '';
  if (e.ok) return `<span class="sval">${esc(e.version || 'whisper.cpp')}</span><span class="vok-tag">${sym('s-check')}${esc(t('set.voiceReady'))}</span>`;
  const again = t('set.voiceCheck');
  return `<span class="sval bad">${esc(faultText(e, t))}</span><button class="btn btn-icon" data-action="voice-check" aria-label="${esc(again)}" data-tip="${esc(again)}"${checking ? ' disabled' : ''}>${sym('s-refresh')}</button>`;
}

const mineHtml = () => S!.settings.voiceTerms.map((w) => `<span class="fchip vterm"><span class="fn">${esc(w)}</span><button type="button" data-action="voice-term-x" data-w="${esc(w)}" aria-label="${esc(t('set.voiceRemove', { w }))}" data-tip="${esc(t('set.voiceRemove', { w }))}">${sym('s-x')}</button></span>`).join('');
const autoHtml = () => (terms?.auto ?? []).map((w) => `<span class="fchip vterm auto"><span class="fn">${esc(w)}</span></span>`).join('');
const tokHtml = () => (terms ? esc(t('set.voiceTokens', { n: terms.tokens, max: terms.budget })) : '');

/** What the pane shows from main: the model's state and the words of the prompt (on opening it, and after a change). */
export async function loadVoicePane() {
  if (!hooked) { hooked = true; onVoiceModel((m) => { model = m; drawVoicePane(); }); }
  const [m, w, e] = await Promise.all([tryCall<VoiceModelView>('voice:model'), tryCall<VoiceTermsView>('voice:terms'), tryCall<EngineView>('voice:engine')]);
  if (m.ok) model = m.v;
  if (w.ok) terms = w.v;
  if (e.ok) engine = e.v;
  drawVoicePane();
}

/** Draws the Voice pane's live parts from what is known now; also on each settings push, so a push that lands while a
 *  word is being saved cannot leave the chips one list behind. */
export function drawVoicePane() {
  if (!ui.settingsShown) return;
  const set = (id: string, html: string) => { const el = document.getElementById(id); if (el && el.innerHTML !== html) el.innerHTML = html; };
  set('set-vmodel', modelHtml());
  set('set-vbin', engineHtml());
  set('set-vmine', mineHtml());
  set('set-vauto', autoHtml());
  set('set-vtok', tokHtml());
  const autoRow = document.getElementById('set-vauto-row');
  if (autoRow) autoRow.hidden = !terms?.auto.length;
}

/** ↻: the engine looked at again from scratch (the program run once more), its button off meanwhile. */
async function checkEngine() {
  if (checking) return;
  checking = true;
  drawVoicePane();
  const r = await tryCall<EngineView>('voice:engine', true);
  checking = false;
  if (r.ok) engine = r.v;
  drawVoicePane();
}

/** Saves the user's words; false when nothing changed (a word already there, or one too long) or it failed. */
async function saveTerms(list: string[]): Promise<boolean> {
  const before = S!.settings.voiceTerms;
  const next = cleanTerms(list);
  if (JSON.stringify(next) === JSON.stringify(before)) return false;
  S!.settings.voiceTerms = next;
  drawVoicePane();
  const r = await tryCall('settings:save', { voiceTerms: next });
  if (!r.ok) {
    S!.settings.voiceTerms = before;
    drawVoicePane();
    toast(r.error, true);
    return false;
  }
  await loadVoicePane();
  return true;
}

/** The pane's buttons: download the model or stop it, remove one of the user's words. True when it was one of them. */
export function voiceAction(action: string, el: HTMLElement): boolean {
  if (action === 'voice-dl') { void tryCall('voice:download'); return true; }
  if (action === 'voice-dlx') { void tryCall('voice:download-cancel'); return true; }
  if (action === 'voice-check') { void checkEngine(); return true; }
  if (action === 'voice-os-settings') { void tryCall('voice:os-settings'); return true; }
  if (action === 'voice-term-x') {
    void saveTerms(S!.settings.voiceTerms.filter((w) => w !== el.dataset.w));
    document.getElementById('set-vterm')?.focus();
    return true;
  }
  return false;
}

/** Enter or a comma in the word field adds what is typed (commas split a paste); Backspace in an empty field takes the last one off. */
export function voiceTermKey(e: KeyboardEvent): boolean {
  const el = e.target as HTMLInputElement | null;
  if (el?.id !== 'set-vterm' || imeKey(e)) return false;
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault();
    const typed = el.value;
    const add = typed.split(',').map((w) => w.trim()).filter(Boolean);
    if (!add.length) return true;
    // The field empties for a word that went in; one that did not stays to be fixed.
    el.value = '';
    void saveTerms([...S!.settings.voiceTerms, ...add]).then((ok) => { if (!ok && !el.value) el.value = typed; });
    return true;
  }
  if (e.key === 'Backspace' && !el.value && S!.settings.voiceTerms.length) {
    e.preventDefault();
    void saveTerms(S!.settings.voiceTerms.slice(0, -1));
    return true;
  }
  return false;
}
