// Stands in for Electron when tests bundle main-process modules (see the test script's --alias).
// The code under test imports these names but must not need a running Electron app.

export const app = {
  isPackaged: false,
  getPath(): string { throw new Error('Electron is not available in tests; set OMA_DATA_DIR.'); },
};

export const safeStorage = {
  isEncryptionAvailable: () => false,
  encryptString: (s: string) => Buffer.from(s, 'utf8'),
  decryptString: (b: Buffer) => b.toString('utf8'),
};

export class BrowserWindow {}
export class WebContentsView {}

export class Notification {
  static isSupported() { return false; }
  show() {}
}

export const nativeImage = {
  createFromDataURL: () => ({ isEmpty: () => true }),
  createFromBuffer: () => ({ isEmpty: () => true, getSize: () => ({ width: 0, height: 0 }), toBitmap: () => Buffer.alloc(0) }),
};

export const protocol = { handle() {}, registerSchemesAsPrivileged() {} };

export const session = { fromPartition: () => ({ setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, on() {} }) };

export const nativeTheme = { shouldUseDarkColors: true };

// Only imported by what a test bundles, never called in one.
export const dialog = {}, globalShortcut = {}, ipcMain = {}, net = {}, screen = {}, shell = {}, systemPreferences = {};
