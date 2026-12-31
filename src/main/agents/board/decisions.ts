// The Dispatcher's board tools for decision cards, notices to the user and script runs (split from dispatcher.ts, T-0523).
import { notSentNote } from '../../../shared/tgAttach';
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { store } from '../../store';
import { awayCardNote } from '../../../shared/awayMode';
import { langName } from '../../i18n';
import { type Decision } from '../../../shared/types';
import { BRIEF_MAX } from '../../../shared/brief';
import { recommendedOf } from '../../../shared/recommend';
import { KEY_MAX, PARTS_MAX } from '../../../shared/decisionParts';
import { CARD_COMMANDS } from '../../../shared/ideSkills';
import { mockupNote } from '../../../shared/mockupPick';
import { commandRefusal } from '../../../shared/changeCard';
import { redactCommand } from '../../../shared/diagnostics';
import { SCRIPT_CMD_MAX, SCRIPT_NAME_MAX, cleanScript, sameScript, sortScripts } from '../../../shared/scripts';
import { ideCardNote } from '../../ideSkills';
import { ok, fail } from './reply';
import { cardSaid, needsWord, noRepo, userSaid } from './word';
import { deadlineFields, CardError, deadlineSaid } from '../dispatcher/cards';
import type { Dispatcher } from '../dispatcher';

export function decisionsTools(d: Dispatcher) {
  return [
    tool('request_decision', 'Put something the user must decide into the decision inbox. The answer arrives later as a "[Decision answer]" message: the option the user picked, exactly as you wrote it, and under it what they wrote themselves, marked "The user\'s own words:". Either can come alone; words that change or limit the option count over it.', {
      question: z.string().describe(`The question as a short title in ${langName()}, at most ${BRIEF_MAX} characters.`),
      options: z.array(z.string()).min(2).max(4).optional().describe('Short button labels, a few words each, with no "(recommended)" in them. Required unless questions is given.'),
      recommended: z.string().optional().describe('The option you recommend, written exactly as in options. The card puts it first and marks it. Leave it out when you have no recommendation.'),
      questions: z.array(z.object({
        key: z.string().describe(`A short key the card shows, such as "L3", at most ${KEY_MAX} characters, unique on the card.`),
        question: z.string().describe(`The question in ${langName()}, at most ${BRIEF_MAX} characters.`),
        options: z.array(z.string()).min(2).max(4).describe('Its short button labels.'),
        recommended: z.string().optional().describe('The option you recommend for it, exactly as in its options. Left out, it waits for the user even when the rest are taken as recommended.'),
      })).min(2).max(PARTS_MAX).optional().describe('Several related questions on one card, answered one at a time and sent together; then leave options and recommended out, and question is the card\'s title. The answer lists each question with the option picked, "(no answer)" for one left unanswered, and the user\'s own words on it under its line.'),
      context: z.string().optional().describe('The full background; the card keeps it behind its details control.'),
      what: z.string().optional().describe(`One line in ${langName()}, at most ${BRIEF_MAX} characters, a phrase not a sentence: what is decided.`),
      why: z.string().optional().describe(`One line in ${langName()}, at most ${BRIEF_MAX} characters, a phrase not a sentence: why the user must decide this, naming what is at stake (the file, branch, PR, task, data or cost) and what the answers change. Never a general phrase such as "needs your input".`),
      risk: z.string().optional().describe(`One line in ${langName()}, at most ${BRIEF_MAX} characters, a phrase not a sentence: what could go wrong or is hard to undo, naming what it touches. Leave it out when nothing is; never "none".`),
      outcome: z.string().optional().describe(`One line in ${langName()}, at most ${BRIEF_MAX} characters, a phrase not a sentence: what happens once it is answered.`),
      needs_user: z.boolean().optional().describe('true when only the user may decide this, even while they are away: risky or irreversible (force push, deleting data or branches with unmerged work), spending money, sending content outside the repository, security-sensitive, or reserved to the user by their rules or memory. Otherwise false. Left out, it counts as true.'),
      refs: z.array(z.object({
        link: z.string().describe('A URL (an artifact, a PR, a page) or an absolute file path.'),
        name: z.string().optional().describe('A short name for it; the URL or the file name when left out.'),
        option: z.string().optional().describe('The option it shows, written exactly as in options (a mock-up per option); left out, it is for the whole question.'),
        question: z.string().optional().describe('With questions: the key of the question it belongs to.'),
      })).max(12).optional().describe('What the user should look at before deciding: mock-ups, reports, documents. The card links them.'),
      mockup_task_id: z.string().optional().describe('When the options are a mock-up task\'s options: its id. Left out, a per-option ref that its report named ties the card to it. The answer then names it with the chosen option\'s link, for create_task\'s mockup_task_id.'),
      ide_command: z.enum(CARD_COMMANDS).optional().describe('Only for the card an "[IDE command …]" tells you to post: that command\'s name. Its rules come again with the answer, which is then only the user\'s to give.'),
      ...deadlineFields,
    }, async (a) => {
      if (!a.questions?.length && (a.options?.length ?? 0) < 2) return ok('Give options (2 to 4) or questions (2 to 6); nothing was posted.');
      let card: Decision;
      try { card = d.postDecision(a); } catch (e) { if (e instanceof CardError) return fail(`${e.message} Nothing was posted.`); throw e; }
      const missed = a.recommended?.trim() && !a.questions?.length && !recommendedOf(card.options) ? ` "recommended" matched none of the options, so none is marked.` : '';
      // Settled at once while away: the mock-up task and the pick (T-0520) come with it, as with an answer.
      const mockup = card.status === 'answered' ? mockupNote(card, card.answer, store.data.tasks) : '';
      return ok(`${awayCardNote(card, !!store.data.away?.on)}${missed}${deadlineSaid(card)}${mockup ? ` ${mockup}` : ''}`);
    }),
    tool('close_decision', 'Close one of your open decision cards (listed under "[Open decision cards]") that the user\'s message in this turn clearly answers, recording it as the card\'s answer. Not for a question back, a different topic, or when unsure which card is meant: then leave it open.', {
      decision_id: z.string(),
      answer: z.string().optional().describe('The option the user chose, or their answer in a few words; the user\'s message when omitted.'),
    }, async (a) => {
      const why = d.closeDecision(a.decision_id, a.answer);
      if (why) return fail(why);
      // A mock-up's card (T-0520): the mock-up task and the pick, as with any other answer.
      const card = store.data.decisions.find((x) => x.id === a.decision_id);
      const mockup = card ? mockupNote(card, card.answer, store.data.tasks) : '';
      const command = card ? ideCardNote(card) : '';
      return ok(`Closed with the user's answer. Follow up on it in this turn.${mockup ? ` ${mockup}` : ''}${command ? `\n${command}` : ''}`);
    }),
    tool('withdraw_decision', 'Take back one of your open decision cards that no longer needs an answer: the work was done another way, the question became moot. It leaves the inbox and its phone message says withdrawn, so no answer to it can be sent any more. To fix a card instead, use update_decision.', {
      decision_id: z.string(),
      reason: z.string().describe(`One line in ${langName()}: why it is withdrawn. The chat shows it.`),
    }, async (a) => {
      const why = d.withdrawCard(a.decision_id, a.reason);
      return why ? fail(why) : ok('Withdrawn: it is out of the inbox and off the phone, and no answer to it will come.');
    }),
    tool('update_decision', 'Fix one of your open decision cards (a wrong question, a missing or outdated option, a new recommendation, more background, other refs). The inbox and its phone message show the new version. Fields left out stay as they are, and so does what the user has written on the card. Not for a run_script card: withdraw it and ask again.', {
      decision_id: z.string(),
      question: z.string().optional().describe(`The new question, a short title in ${langName()}, at most ${BRIEF_MAX} characters.`),
      options: z.array(z.string()).min(2).max(4).optional().describe('All the options again, as short button labels; they replace the old ones.'),
      recommended: z.string().optional().describe('The option you now recommend, written exactly as in the options.'),
      context: z.string().optional().describe('The new full background, replacing the old.'),
      refs: z.array(z.object({ link: z.string(), name: z.string().optional(), option: z.string().optional() })).max(12).optional().describe('The links to look at, replacing the old ones; [] removes them.'),
      ...deadlineFields,
    }, async (a) => {
      const why = d.editCard(a);
      const card = store.data.decisions.find((x) => x.id === a.decision_id);
      return why ? fail(why) : ok(`Updated: the inbox and the phone show the new version. An answer comes as a "[Decision answer]" as before.${card ? deadlineSaid(card) : ''}`);
    }),
    tool('notify_user', 'Tell the user something they must see now that is neither a result card nor a decision card: an action only they can take outside the app ("reinstall the plugin and restart HFS"), or a problem that stops work while they are away. It goes to their phone (Telegram, when connected) whatever news they switched on, and into this chat. Never for routine progress, a task starting or ending (its card tells them), a question (request_decision) or what your reply already says. At most 3 an hour; the same words again within 6 hours are not sent.', {
      text: z.string().describe(`In ${langName()}: the first line says it all; a few lines at most.`),
      links: z.array(z.string()).max(5).optional().describe('URLs or absolute file paths to open.'),
      files: z.array(z.string()).max(10).optional().describe('Absolute paths of screenshots (PNG/JPG) or reports (HTML/MD/PDF) to attach: the phone gets images as photos and the rest as documents. Only files in Worker worktrees, workspaces or scratchpads go; secrets never.'),
    }, async (a) => {
      const r = d.notifyUser(a.text, a.links ?? [], a.files ?? []);
      if ('error' in r) return fail(r.error);
      // Files that did not go with it (T-0573): said here, so the answer can point to them on the computer.
      const left = notSentNote(r.skipped);
      return ok(r.phone ? `Shown in the chat and sent to the phone.${left ? ` ${left}` : ''}` : 'Shown in the chat; Telegram is not connected, so it did not go to the phone.');
    }),
    tool('saved_scripts', 'List the user\'s saved scripts with their commands, save one (new, or a new command for the one of that name and place), or remove one. Saving and removing wait for the user\'s own press on a card that shows the exact command. Only when the user asks. To run one, use run_script.', {
      action: z.enum(['list', 'save', 'remove']),
      name: z.string().optional(),
      command: z.string().optional().describe('With save: the whole command.'),
      repo: z.string().optional().describe('Where it runs: a repository name; left out, the IDE home.'),
      why: z.string().optional().describe(`For the card, one line in ${langName()}, a phrase.`),
      user_said: userSaid,
    }, async (a) => {
      const all = store.data.scripts ?? [];
      if (a.action === 'list') return ok(sortScripts(all).map((s) => `- "${s.name}" (${s.repo || 'IDE home'})\n${redactCommand(s.cmd).split('\n').map((l) => `    ${l}`).join('\n')}`).join('\n') || 'No saved scripts.');
      const no = needsWord(d, a.user_said, `a saved script's ${a.action === 'save' ? 'command' : 'removal'}`);
      if (no) return fail(no);
      const repo = a.repo?.trim() ? store.repo(a.repo.trim())?.name : '';
      if (repo === undefined) return fail(noRepo(a.repo!));
      const name = (a.name ?? '').replace(/\s+/g, ' ').trim();
      const has = all.find((s) => sameScript(s, { name, repo }));
      if (a.action === 'remove') {
        if (!has) return fail(`No saved script "${name}" in ${repo || 'the IDE home'}.`);
        return ok(cardSaid(d.askChange({ items: [{ kind: 'script', id: has.id, name: has.name, repo: has.repo, from: has.cmd, to: null }] }, a.why), `remove the script "${has.name}"`));
      }
      const bad = name.length > SCRIPT_NAME_MAX ? `The name is longer than ${SCRIPT_NAME_MAX} characters.` : commandRefusal((a.command ?? '').replace(/\r\n?/g, '\n'), SCRIPT_CMD_MAX);
      const v = cleanScript({ name, cmd: a.command, repo });
      if (bad || !v.ok) return fail(`Nothing was posted. ${bad ?? 'save needs a name and a command.'}`);
      if (has?.cmd === v.value.cmd) return ok(`"${has.name}" has that command already.`);
      return ok(cardSaid(d.askChange({ items: [{ kind: 'script', id: has?.id ?? null, name: has?.name ?? v.value.name, repo, from: has?.cmd ?? null, to: v.value.cmd }] }, a.why), `save the script "${has?.name ?? v.value.name}"`));
    }),
    tool('run_script', 'Ask to run one of the user\'s saved scripts (the Scripts tab, the ones they run themselves as [Shell run]), such as "deploy" or "release". It never runs at once: a card in the inbox and on the phone shows the exact command, and only the user\'s own approval runs it, never an answer on their behalf, also while they are away. Once it has run, its output comes to you as a [Shell run]; a "[Decision answer]" means it was not run (declined, or the user wrote words with their yes: follow those, and ask again if it should still run). Only a saved script by its name; no other command.', {
      script_name: z.string().describe('The saved script\'s name.'),
      repo: z.string().optional().describe('Where it runs: a repository name, or "" for the IDE home. Needed only when scripts in several places share the name.'),
      why: z.string().optional().describe(`One line in ${langName()}, a phrase: why it should run now.`),
    }, async (a) => {
      const r = d.askScript(a);
      return 'error' in r ? fail(r.error) : ok(r.again ? `A card already asks to run it (${r.id}); it is still waiting for the user.` : `Card ${r.id} asks the user to run it. Nothing runs until they approve it.`);
    }),
  ];
}
