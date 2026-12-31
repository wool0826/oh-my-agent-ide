// The Dispatcher's board tools for suggested reply buttons under its own messages (T-0871).
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { langName } from '../../i18n';
import { REPLIES_MAX, REPLY_LABEL_MAX } from '../../../shared/suggestedReplies';
import { ok, fail } from './reply';
import type { Dispatcher } from '../dispatcher';

export function repliesTools(d: Dispatcher) {
  return [
    tool('suggest_replies', 'Put one to three short replies as buttons under your final message of this turn; one press sends that reply as the user\'s. Call it just before you write that message, and do not mention the buttons in it. For a message that waits for a simple reply: the user did what you asked, a small yes or no, a pick of the next step. Never for a real decision or anything risky or irreversible (request_decision), and not on every message.', {
      replies: z.array(z.object({
        label: z.string().describe(`The button, in the user's voice and in ${langName()}, at most ${REPLY_LABEL_MAX} characters, such as "Logged in".`),
        text: z.string().optional().describe('What is sent, only when it must say more than the label. The user sees it as their message.'),
      })).min(1).max(REPLIES_MAX),
    }, async (a) => {
      const why = d.suggestReplies(a.replies);
      return why ? fail(`${why} No buttons were added.`) : ok('The buttons go under your next message. Write it now.');
    }),
    tool('close_replies', 'Take the reply buttons off one of your messages (listed under "[Open reply buttons]"). With answered true: the user\'s message in this turn clearly answers it in their own words; it is then shown as the reply to that message. With answered false: the question is moot, because it was done another way. For a different topic, or when unsure, leave the buttons and say nothing about them.', {
      message_id: z.string(),
      answered: z.boolean(),
    }, async (a) => {
      const why = d.closeReplies(a.message_id, a.answered);
      return why ? fail(why) : ok(a.answered ? 'Closed: the user\'s message is shown as the reply. Follow up on it in this turn.' : 'Closed: the buttons are gone.');
    }),
  ];
}
