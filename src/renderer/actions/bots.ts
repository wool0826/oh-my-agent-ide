// What the Bots view does (T-0317): Bot Home, its tabs, the new-bot dialog and a builder's proposal card.
import { openCardFiles, pickCardFile, trialFromCard } from '../ui/botCard';
import { applyTidy, rejectTidy, tidyMemory, checkClis, closeRun, cancelSecret, editSecret, refreshMcp, rerunTrigger, openFolder as openBotFolder, pickFile, pickRun, pickTab, retryRead, rollback, saveSecret, setSecretFrom, setRunFilter, showFailedRun, setRunView, toggleCompare, trialBot } from '../ui/botTabs';
import { addBotTrigger, askBot, botDlgOutside, copyBotCli, closeBotDialog, dropBotTrigger, newBotMenu, openBot, openBotDialog, openBuilderFor, pickBotModel, pickBotRepo, pickBotTemplate, removeBot, renderBots, runBot, saveBot, trigMenu } from '../ui/bots';
import { call, S, store, ui } from '../ui/core';
import { go } from '../ui/history';
import { renderSidebar } from '../ui/sidebar';
import { renderAll } from '../ui/draw';

/** A planned run on Bot Home: its bot's settings, where its triggers are added and removed (T-0421). */
function openAutoEdit(id: string) {
  const botId = S!.automations.find((a) => a.id === id)?.botId;
  if (botId) openBotDialog(botId);
}

export async function botsAct(a: string, el: HTMLElement, e: Event, pass: () => void) {
  const id = el.dataset.id ?? '';
  switch (a) {
    // Bots (T-0317): the view, Bot Home's buttons and the new-bot dialog.
    case 'bot-open': if (id) openBot(id, el.dataset.v); break;
    case 'bots-view': go({ view: 'bots' }); break;
    // The Bots view shows its own list while the sidebar's section is folded (T-0342).
    case 'bots-fold': ui.botsFold = !ui.botsFold; store('oma.botsFold', ui.botsFold); renderSidebar(); if (ui.view === 'bots') renderBots(); break;
    case 'bot-new': newBotMenu(el); break;
    case 'bot-edit': if (id) openBotDialog(id); break;
    case 'bot-run': if (id) await runBot(id); break;
    case 'bot-ask': if (id) await askBot(id); break;
    case 'bot-cli-copy': copyBotCli(el); break;
    case 'bot-pause': if (id) await call('bot:pause', id, el.dataset.v === '1'); break;
    case 'bot-memory': if (id) go({ view: 'memory', memSel: id }); break;
    case 'bot-auto': if (id) openAutoEdit(id); break;
    case 'bot-trig-menu': trigMenu(el); break;
    case 'bot-dlg-close': closeBotDialog(); break;
    case 'bot-dlg-out': botDlgOutside(); break;
    case 'bot-dlg-cancel': closeBotDialog(false); break;
    case 'bot-tpl': pickBotTemplate(el.dataset.v); break;
    case 'bot-repo': pickBotRepo(el); break;
    case 'bot-model': pickBotModel(el); break;
    case 'bot-trig-add': addBotTrigger(el); break;
    case 'bot-trig-x': dropBotTrigger(Number(el.dataset.v)); break;
    case 'bot-save': await saveBot(); break;
    case 'bot-remove': await removeBot(); break;
    // A bot builder's proposal card (T-0315): another file, a dry run, its folder.
    case 'bot-card-file': if (id) { pickCardFile(id, el.dataset.v); renderAll(true); } break;
    case 'bot-card-trial': if (id) await trialFromCard(id, () => renderAll(true)); break;
    case 'bot-card-files': if (id) await openCardFiles(id); break;
    // Bot Home's tabs (T-0315): Runs (filter, a run's detail) and Script (dry run, builder, versions, secrets, files).
    case 'bot-tab': pickTab(el.dataset.v); break;
    case 'bot-runs-f': if (id) setRunFilter(id, el.dataset.v); break;
    case 'bot-run-pick': if (id) pickRun(id, el.dataset.v); break;
    case 'bot-err-out': if (id) showFailedRun(id, el.dataset.v); break;
    case 'bot-rerun': if (id) await rerunTrigger(id, el.dataset.v); break;
    case 'bot-cli-check': if (id) checkClis(id); break;
    case 'bot-mem-tidy': if (id) await tidyMemory(id); break;
    case 'bot-mem-reject': if (id) rejectTidy(id); break;
    case 'bot-mem-apply': if (id) await applyTidy(id); break;
    case 'bot-mcp-refresh': if (id) void refreshMcp(id, el.dataset.v); break;
    case 'bot-retry': if (id) retryRead(id, el.dataset.v); break;
    case 'bot-run-view': if (id) setRunView(id, el.dataset.v); break;
    case 'bot-run-close': if (id) closeRun(id); break;
    case 'bot-folder': if (id) await openBotFolder(id, el.dataset.v); break;
    case 'bot-trial': if (id) await trialBot(id); break;
    case 'bot-fix': if (id) openBuilderFor(id); break;
    case 'bot-compare': if (id) toggleCompare(id, el.dataset.v); break;
    case 'bot-rollback': if (id) await rollback(id, el.dataset.v); break;
    case 'bot-file': if (id) pickFile(id, el.dataset.v); break;
    case 'bot-secret-edit': if (id) editSecret(id, el.dataset.v); break;
    case 'bot-secret-go': if (id) setSecretFrom(id, el.dataset.v); break;
    case 'bot-secret-cancel': if (id) cancelSecret(id); break;
    case 'bot-secret-save': if (id) await saveSecret(id, el.dataset.v); break;
    case 'bot-secret-clear': if (id) await saveSecret(id, el.dataset.v, true); break;
    // Another module's action: said before the first await, so act() goes on in the same step.
    default: pass();
  }
}
