import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Eye, EyeOff, LogIn, Trash2 } from 'lucide-react';
import { useAuthStore } from '../store/auth';
import { colors } from '../theme';

export type SavedAccount = { id: string; username: string; displayName: string; updatedAt: number };

/**
 * Shared list of remembered logins: tap an entry to sign in as that account,
 * reveal its decrypted password or forget it entirely.
 */
export function SavedAccountsList({ onSwitched }: { onSwitched?: () => void }) {
  const login = useAuthStore((state) => state.login);
  const currentUser = useAuthStore((state) => state.user);
  const [saved, setSaved] = useState<SavedAccount[]>([]);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    const bridge = window.platinum?.savedAccounts;
    const list = bridge ? await bridge.list().catch(() => []) : [];
    // Only other people's registered accounts: the one you are signed in as
    // (and any guest session) is not offered here.
    const current = (currentUser?.username || '').toLowerCase();
    const others = (Array.isArray(list) ? list : []).filter(
      (account) => !current || account.username.toLowerCase() !== current,
    );
    setSaved(others);
  };

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.username]);

  const signIn = async (account: SavedAccount) => {
    if (busy) return;
    setBusy(account.id);
    setError(null);
    const result = await window.platinum?.savedAccounts.password(account.id);
    if (!result?.password) {
      setBusy(null);
      setError('Не удалось расшифровать пароль этого аккаунта');
      return;
    }
    const ok = await login(account.username, result.password);
    setBusy(null);
    if (ok) onSwitched?.();
  };

  const reveal = async (account: SavedAccount) => {
    if (revealed[account.id]) {
      setRevealed((state) => {
        const next = { ...state };
        delete next[account.id];
        return next;
      });
      return;
    }
    const result = await window.platinum?.savedAccounts.password(account.id);
    if (result?.password) setRevealed((state) => ({ ...state, [account.id]: result.password! }));
  };

  const forget = async (account: SavedAccount) => {
    await window.platinum?.savedAccounts.remove(account.id);
    setRevealed((state) => {
      const next = { ...state };
      delete next[account.id];
      return next;
    });
    await refresh();
  };

  if (saved.length === 0) {
    return (
      <Text style={{ color: colors.textFaint, fontSize: 11.5, lineHeight: 18 }}>
        Других сохранённых аккаунтов нет. Отметь «Запомнить пароль» при входе — зарегистрированный аккаунт появится
        здесь, и можно будет зайти под ним в один клик.
      </Text>
    );
  }

  return (
    <View style={{ gap: 8 }}>
      {saved.map((account) => (
        <View
          key={account.id}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 9,
            paddingHorizontal: 10,
            paddingVertical: 8,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface,
          }}
        >
          <Pressable
            onPress={() => void signIn(account)}
            disabled={busy === account.id}
            className="no-drag"
            style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9 }}
          >
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 9,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'var(--accent-soft)',
              }}
            >
              <Text style={{ color: colors.lilac, fontSize: 12, fontWeight: '700' }}>
                {(account.displayName || account.username).slice(0, 1).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: colors.text, fontSize: 12.5, fontWeight: '600' }}>
                {busy === account.id ? 'Входим…' : account.displayName || account.username}
              </Text>
              <Text numberOfLines={1} style={{ color: colors.textFaint, fontSize: 10, marginTop: 1 }}>
                {revealed[account.id] ? `Пароль: ${revealed[account.id]}` : `@${account.username}`}
              </Text>
            </View>
            <LogIn size={13} color={colors.textFaint} />
          </Pressable>
          <Pressable
            onPress={() => void reveal(account)}
            className="no-drag"
            accessibilityLabel={revealed[account.id] ? 'Скрыть пароль' : 'Показать пароль'}
            style={{ padding: 6, borderRadius: 8 }}
          >
            {revealed[account.id] ? <EyeOff size={14} color={colors.textFaint} /> : <Eye size={14} color={colors.textFaint} />}
          </Pressable>
          <Pressable
            onPress={() => void forget(account)}
            className="no-drag"
            accessibilityLabel="Удалить из сохранённых"
            style={{ padding: 6, borderRadius: 8 }}
          >
            <Trash2 size={14} color={colors.textFaint} />
          </Pressable>
        </View>
      ))}
      {error ? <Text style={{ color: colors.danger, fontSize: 11 }}>{error}</Text> : null}
      <Text style={{ color: colors.textFaint, fontSize: 9.5, lineHeight: 15 }}>
        Пароли зашифрованы через Windows и хранятся только на этом компьютере.
      </Text>
    </View>
  );
}
