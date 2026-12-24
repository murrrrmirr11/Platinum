import { contextBridge, ipcRenderer } from 'electron';

function arg(name: string): string {
  const prefix = `--${name}=`;
  const found = process.argv.find((value) => value.startsWith(prefix));
  return found ? found.slice(prefix.length) : '';
}

const api = {
  apiBase: arg('api-base'),
  version: arg('app-version'),
  platform: process.platform,
  isDesktop: true,
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    getPosition: () => ipcRenderer.invoke('window:get-position') as Promise<[number, number]>,
    setPosition: (x: number, y: number) => ipcRenderer.invoke('window:set-position', x, y) as Promise<void>,
    onMaximizeChange: (callback: (maximized: boolean) => void) => {
      const listener = (_event: unknown, value: boolean) => callback(value);
      ipcRenderer.on('window:maximized', listener);
      return () => ipcRenderer.removeListener('window:maximized', listener);
    },
  },
  discord: {
    configure: (clientId: string, enabled: boolean) =>
      ipcRenderer.invoke('discord:configure', { clientId, enabled }) as Promise<boolean>,
    status: () =>
      ipcRenderer.invoke('discord:status') as Promise<{ clientId: string; enabled: boolean; connected: boolean }>,
    activity: (payload: unknown) => ipcRenderer.invoke('discord:activity', payload) as Promise<boolean>,
    clear: () => ipcRenderer.invoke('discord:clear') as Promise<void>,
  },
  info: () => ipcRenderer.invoke('app:info'),
  openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),
  openPath: (target: string) => ipcRenderer.invoke('app:open-path', target),
  showItem: (target: string) => ipcRenderer.invoke('app:show-item', target),
  pickImage: () => ipcRenderer.invoke('app:pick-image') as Promise<string | null>,
  exportAccounts: () => ipcRenderer.invoke('app:export-accounts') as Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>,
  savedAccounts: {
    list: () =>
      ipcRenderer.invoke('accounts:saved:list') as Promise<
        Array<{ id: string; username: string; displayName: string; updatedAt: number }>
      >,
    canStore: () => ipcRenderer.invoke('accounts:saved:can-store') as Promise<boolean>,
    save: (input: { userId?: string; username: string; displayName: string; password: string }) =>
      ipcRenderer.invoke('accounts:saved:save', input) as Promise<{
        ok: boolean;
        account?: { id: string; username: string; displayName: string; updatedAt: number };
        error?: string;
      }>,
    remove: (id: string) => ipcRenderer.invoke('accounts:saved:remove', id) as Promise<{ ok: boolean }>,
    password: (id: string) =>
      ipcRenderer.invoke('accounts:saved:password', id) as Promise<{ password: string | null }>,
  },
  proxy: {
    get: () => ipcRenderer.invoke('app:get-proxy') as Promise<{ url: string }>,
    set: (url: string) => ipcRenderer.invoke('app:set-proxy', url) as Promise<{ ok: boolean; url?: string; error?: string }>,
    test: (url?: string) => ipcRenderer.invoke('app:test-proxy', url) as Promise<{ ok: boolean; error?: string }>,
    detectTor: () => ipcRenderer.invoke('app:detect-tor') as Promise<{ ok: boolean; url?: string; error?: string }>,
  },
};

contextBridge.exposeInMainWorld('platinum', api);

export type PlatinumBridge = typeof api;
