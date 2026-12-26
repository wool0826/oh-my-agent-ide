// What the Settings sheet's buttons do: accounts, folders, sounds, the font, updates and diagnostics.
import { FONT_SIZE_DEFAULT } from '../../shared/font';
import { $, call, Pane, playSound, S, t, toast, tryCall, ui } from '../ui/core';
import { midPath } from '../../shared/pathText';
import { setJira, showFailedChecks } from '../ui/repos';
import { focusFirst, focusLost } from '../ui/layer';
import { accAddError, accAddFailed, closeSettings, closeSettingsAsk, loadModels, openSettings, previewFont, readSettingsForm, saveSettingsNow, showPane } from '../ui/settings';

export async function settingsAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  switch (a) {
    case 'close-settings': closeSettings(); break;
    // The first-run step in the chat: what is missing on this computer, opened.
    case 'setup-tools': showFailedChecks(); openSettings('about'); break;
    case 'pane': showPane(id as Pane); break;
    case 'diag-export': {
      (el as HTMLButtonElement).disabled = true;
      const file = await call<string | null>('diag:export');
      (el as HTMLButtonElement).disabled = false;
      if (file) toast(t('set.diagSaved'));
      break;
    }
    case 'jira-token-clear': {
      const r = await tryCall('jira:token', '');
      if (!r.ok) { toast(r.error, true); break; }
      setJira(undefined); S!.settings.jiraTokenSet = false; openSettings();
      break;
    }
    case 'acc-add': {
      const r = await tryCall('account:add', $<HTMLInputElement>('#acc-label').value, 'token', $<HTMLInputElement>('#acc-token').value, $<HTMLInputElement>('#acc-plan').value);
      if (!r.ok) { accAddFailed('token', r.error); break; }
      accAddError('');
      $<HTMLInputElement>('#acc-token').value = ''; $<HTMLInputElement>('#acc-label').value = ''; toast(t('toast.accAdded'));
      break;
    }
    case 'acc-add-login': {
      const r = await tryCall('account:add', $<HTMLInputElement>('#acc-label').value || t('acc.loginName'), 'login', '', $<HTMLInputElement>('#acc-plan').value);
      if (!r.ok) { accAddFailed('login', r.error); break; }
      accAddError('');
      $<HTMLInputElement>('#acc-label').value = ''; ui.accKind = 'token'; toast(t('toast.loginAdded'));
      break;
    }
    case 'acc-add-chatgpt': {
      const r = await tryCall('account:addChatgpt', $<HTMLInputElement>('#acc-label').value);
      if (!r.ok) { accAddFailed('chatgpt', r.error); break; }
      accAddError('');
      $<HTMLInputElement>('#acc-label').value = ''; ui.accKind = 'token'; toast(t('toast.chatgptAdded')); void loadModels('now');
      break;
    }
    case 'acc-menu': ui.accMenu = ui.accMenu === id ? null : id; ui.accRename = null; openSettings(); break;
    case 'acc-dismiss': ui.accMenu = null; ui.accRename = null; openSettings(); break;
    case 'acc-rename': ui.accMenu = null; ui.accRename = id; openSettings(); break;
    case 'acc-rename-cancel': closeSettingsAsk(); break;
    case 'acc-rename-save': {
      const nv = ($('#acc-rename') as HTMLInputElement | null)?.value.trim();
      if (nv) {
        const r = await tryCall('account:rename', id, nv);
        // Not saved: the field stays open with the name typed.
        if (!r.ok) { toast(r.error, true); break; }
      }
      if (ui.accRename === id) closeSettingsAsk(); else openSettings();
      break;
    }
    case 'acc-refresh': ui.accMenu = null; openSettings(); await call('usage:refresh'); break;
    case 'acc-plan': ui.accMenu = null; openSettings(); await call('account:plan', id, el.dataset.v); break;
    case 'acc-permit': ui.accMenu = null; openSettings(); await call('account:permit', id, el.dataset.v); break;
    case 'acc-resume-all': await call('account:resumeAll'); break;
    case 'acc-remove': ui.accMenu = null; ui.accRemove = id; openSettings(); break;
    case 'acc-remove-cancel': closeSettingsAsk(); break;
    case 'acc-remove-ok':
      closeSettingsAsk();
      await call('account:remove', id);
      if (focusLost()) focusFirst('#sheet [data-action="acc-menu"]', '#acc-label');
      break;
    case 'pick-home': {
      const p = await call<string | null>('settings:pickHome');
      if (p) {
        $<HTMLInputElement>('#set-home').value = p;
        const v = $('#set-home-v');
        v.textContent = midPath(p);
        v.dataset.tip = p;
        void saveSettingsNow();
      }
      break;
    }
    case 'pick-sound': {
      const p = await call<string | null>('sound:pick');
      if (p) { $<HTMLInputElement>('#set-sfile').value = p; void saveSettingsNow(); }
      break;
    }
    case 'restart-later': ui.restartAsk = false; openSettings(); break;
    case 'restart-now': await call('app:relaunch'); break;
    case 'update-apply': await call('update:apply'); break;
    case 'update-build': await call('update:build'); break;
    case 'update-check': await call('update:check'); break;
    case 'update-log': await call('update:log'); break;
    case 'models-refresh': void loadModels('now'); break;
    case 'font-reset': {
      $<HTMLInputElement>('#set-font').value = '';
      $<HTMLInputElement>('#set-fsize').value = String(FONT_SIZE_DEFAULT);
      previewFont();
      void saveSettingsNow();
      break;
    }
    case 'sound-test': {
      const f = { ...S!.settings, ...readSettingsForm() };
      await playSound(el.dataset.v === 'done' ? f.doneSound : f.sound, f.soundVolume, f.customSound);
      break;
    }
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}
