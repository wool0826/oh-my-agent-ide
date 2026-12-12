import { app } from 'electron';
import { bots } from './bots';
import { store } from './store';
import { log } from './log';
import { botRunArg } from '../shared/botCli';

/**
 * How this app is started from a terminal (T-0347, shared/botCli.ts): its program, and the app folder after it while it
 * is not packaged (a development or test checkout runs as `electron <folder>`). With the platform, for the quoting.
 */
export function botRunLaunch(): { launch: string[]; platform: string } {
  return { launch: app.isPackaged ? [process.execPath] : [process.execPath, app.getAppPath()], platform: process.platform };
}

/** Launches with --bot-run that came before the bots were ready: run once they are. */
const waiting: string[][] = [];
let ready = false;

/**
 * A launch's arguments (the first one's, or a second launch's): with --bot-run <name> that bot runs now, or once the
 * bots are ready; why it did not goes to the chat. False when the launch names no bot.
 */
export function runFromLaunch(argv: readonly string[]): boolean {
  const name = botRunArg(argv);
  if (!name) return false;
  if (!ready) { waiting.push([...argv]); return true; }
  try {
    log.info('bot run from the command line', bots.runNamed(name).name);
  } catch (e) {
    log.warn('bot run from the command line refused', name, (e as Error).message);
    store.chat('error', (e as Error).message);
    store.changed();
  }
  return true;
}

/** The bots and the Dispatcher are wired up: the first launch's bot runs, and any a second launch sent meanwhile. */
export function botsReady(first: readonly string[]) {
  ready = true;
  runFromLaunch(first);
  for (const argv of waiting.splice(0)) runFromLaunch(argv);
}
