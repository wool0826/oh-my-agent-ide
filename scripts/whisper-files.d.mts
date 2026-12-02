// Types for whisper-files.mjs, for the tests.
export function engineBin(platform: string): string;
export function engineFiles(platform: string): string[];
export function engineProblems(dir: string, platform: string, fsx?: { existsSync(p: string): boolean; statSync(p: string): { mode: number } }): string[];
export function buildToolProblems(platform: string, has: (cmd: string, args: string[]) => boolean): string[];
export function buildToolsMessage(version: string, problems: string[]): string;
export const PREBUILT_SYSTEMS: string[];
export function prebuiltName(tag: string, platform: string, arch: string): string;
export function prebuiltFor(pins: { tag?: string; repo?: string; release?: string; sha256?: Record<string, unknown> } | null, tag: string, platform: string, arch: string, base?: string): { name: string; sha256: string; url: string } | null;
