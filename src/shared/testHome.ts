// Tests must never touch the user's real IDE home (T-0415): the unit runner sets OMA_HOME to a temp folder
// (test/setup.mjs), settings fall back to it, and paths() refuses the real home while a test runs.

/** The folder name of the IDE home under the user's home folder when settings name none. */
export const HOME_DIR = 'oh-my-agent-ide';

const norm = (p: string, foldCase: boolean) => {
  const s = p.replace(/\\/g, '/').replace(/\/+$/, '');
  return foldCase ? s.toLowerCase() : s;
};

/**
 * Why a test may not use this home, or null when it may. `home` and `realHome` are resolved paths; `underTest` is
 * true under the Node test runner (NODE_TEST_CONTEXT); `foldCase` for file systems that ignore case (Windows, macOS).
 */
export function testHomeError(home: string, realHome: string, underTest: boolean, foldCase: boolean): string | null {
  if (!underTest || norm(home, foldCase) !== norm(realHome, foldCase)) return null;
  return `A test resolved the IDE home to the real one (${home}). Run tests with test/setup.mjs (OMA_HOME) or give the test settings its own home.`;
}
