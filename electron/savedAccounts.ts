import fs from 'node:fs';
import path from 'node:path';
import { safeStorage } from 'electron';

export interface SavedAccountMeta {
  id: string;
  username: string;
  displayName: string;
  updatedAt: number;
}

interface SavedAccountRecord extends SavedAccountMeta {
  secret: string;
}

/**
 * Remembers account logins between sessions. Passwords are encrypted with
 * Electron's safeStorage (DPAPI on Windows, keyring on Linux) and are only
 * decrypted on an explicit request, never written to disk in plain text.
 */
export class SavedAccounts {
  private file: string;
  private items: SavedAccountRecord[] = [];

  constructor(userDataDir: string) {
    this.file = path.join(userDataDir, 'saved-accounts.json');
    this.load();
  }

  private load() {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.items = Array.isArray(data)
        ? data.filter(
            (item) =>
              item &&
              typeof item.id === 'string' &&
              typeof item.username === 'string' &&
              typeof item.secret === 'string',
          )
        : [];
    } catch {
      this.items = [];
    }
  }

  private persist() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2), 'utf8');
  }

  list(): SavedAccountMeta[] {
    return this.items.map(({ secret: _secret, ...meta }) => meta);
  }

  canStore(): boolean {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  save(input: { userId?: string; username: string; displayName: string; password: string }): SavedAccountMeta {
    const username = String(input.username || '').trim().slice(0, 64);
    const password = String(input.password || '');
    if (!username || !password) throw new Error('Нечего сохранять');
    if (!this.canStore()) throw new Error('Шифрование паролей недоступно на этом устройстве');
    const id = String(input.userId || username.toLowerCase()).slice(0, 80);
    const secret = safeStorage.encryptString(password).toString('base64');
    const record: SavedAccountRecord = {
      id,
      username,
      displayName: String(input.displayName || username).slice(0, 80),
      updatedAt: Date.now(),
      secret,
    };
    this.items = this.items.filter(
      (item) => item.id !== id && item.username.toLowerCase() !== username.toLowerCase(),
    );
    this.items.unshift(record);
    this.persist();
    const { secret: _secret, ...meta } = record;
    return meta;
  }

  remove(id: string): boolean {
    const before = this.items.length;
    this.items = this.items.filter((item) => item.id !== id);
    if (this.items.length !== before) this.persist();
    return this.items.length !== before;
  }

  password(id: string): string | null {
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return null;
    try {
      return safeStorage.decryptString(Buffer.from(item.secret, 'base64'));
    } catch {
      return null;
    }
  }
}
