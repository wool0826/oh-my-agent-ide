// Types for after-pack.mjs, for the tests.
export interface PackContext { electronPlatformName: string; appOutDir: string; packager: { appInfo: { productFilename: string } } }
export function resourcesDir(ctx: PackContext): string;
export default function afterPack(ctx: PackContext): Promise<void>;
