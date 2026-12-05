/** The whole reply of a Dispatcher turn with nothing to say; it is not shown in the chat. */
const NOOP_RE = /^[\s`*"'.]*NOOP[\s`*"'.!]*$/i;

/** True when a Dispatcher reply is only NOOP (with whitespace or quote marks around it), not a message. */
export function isNoopReply(text: string): boolean {
  return NOOP_RE.test(text);
}
