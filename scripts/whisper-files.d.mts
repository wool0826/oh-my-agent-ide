// Types for whisper-files.mjs, for the tests.
export function engineBin(platform: string): string;
export function engineFiles(platform: string): string[];
export function engineProblems(dir: string, platform: string, fsx?: { existsSync(p: string): boolean; statSync(p: string): { mode: number } }): string[];
export function buildToolProblems(platform: string, has: (cmd: string, args: string[]) => boolean): string[];
export function buildToolsMessage(version: string, problems: string[]): string;
