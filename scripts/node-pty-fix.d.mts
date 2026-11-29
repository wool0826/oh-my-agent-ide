// Types for node-pty-fix.mjs, for the tests.
export const HELPER_LINES: [string, string][];
export function fixHelperPath(src: string): { text: string; state: 'fixed' | 'done' | 'unknown' };
