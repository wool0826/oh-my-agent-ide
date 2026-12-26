/**
 * Whether a key press belongs to an input method (Korean, Japanese, …) that is composing text, not to the app: the
 * Enter that ends a syllable must not send. Some presses come with `isComposing` already false and the key code 229,
 * so both are looked at. The one check for every key handler of the window and of the quick window.
 */
export const imeKey = (e: { isComposing?: boolean; keyCode?: number }): boolean => !!e.isComposing || e.keyCode === 229;
