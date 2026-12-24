import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Eye, EyeOff, LogIn, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import type { User } from '@shared/types';
import { api } from '../lib/api';
import { useAuthStore } from '../store/auth';
import { colors } from '../theme';

type SavedAccount = { id: string; username: string; displayName: string; updatedAt: number };

/**
 * Everyone who registered on this computer, read straight from the local
 * database. When a password for an account was remembered (encrypted via
 * Windows DPAPI) the row offers one-click sign-in, password reveal and forget.
 */
export function RegisteredAccountsList({ onSwitched }: { onSwitched?: () => void }) {
  const login = useAuthStore((state) => state.login);
  const currentUser = useAuthStore((state) => state.user);
  const [users, setUsers] = useState<User[]>([]);
  const [saved, setSaved] = useState<SavedAccount[]>([]);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const response = await api.users();
      setUsers((response.users || []).filter((account) => !account.isGuest));
      setLoadError(null);
    } catch {
      setLoadError('Не удалось получить список аккаунтов');
    }
    const bridge = window.platinum?.savedAccounts;
    const list = bridge ? await bridge.list().catch(() => []) : [];
    setSaved(Array.isArray(list) ? list : []);
  };

  useEffect(() => {
    void refresh();
  }, []);

  const savedFor = (username: string) =>
    saved.find((entry) => entry.username.toLowerCase() === username.toLowerCase());

  const signIn = async (account: User) => {
    if (busy) return;
    const record = savedFor(account.username);
    if (!record) {
      setError(`Пароль @${account.username} не сохранён — войди по паролю`);
      return;
    }
    setBusy(account.id);
    setError(null);
    const result = await window.platinum?.savedAccounts.password(record.id);
    if (!result?.password) {
      setBusy(null);
      setError('Не удалось расшифровать пароль этого аккаунта');
      return;
    }
    const ok = await login(account.username, result.password);
    setBusy(null);
    if (ok) onSwitched?.();
  };

  const reveal = async (account: User) => {
    const record = savedFor(account.username);
    if (!record) return;
    if (revealed[record.id]) {
      setRevealed((state) => {
        const next = { ...state };
        delete next[record.id];
        return next;
      });
      return;
    }
    const result = await window.platinum?.savedAccounts.password(record.id);
    if (result?.password) setRevealed((state) => ({ ...state, [record.id]: result.password! }));
  };

  const forget = async (account: User) => {
    const record = savedFor(account.username);
    if (!record) return;
    await window.platinum?.savedAccounts.remove(record.id);
    setRevealed((state) => {
      const next = { ...state };
      delete next[record.id];
      return next;
    });
    await refresh();
  };

  if (loadError) {
    return <Text style={{ color: colors.danger, fontSize: 11.5 }}>{loadError}</Text>;
  }

  if (users.length === 0) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <UserPlus size={14} color={colors.textFaint} style={{ marginTop: 2 }} />
        <Text style={{ color: colors.textFaint, fontSize: 11.5, lineHeight: 18, flex: 1 }}>
          Зарегистрированных аккаунтов пока нет — только гостевые профили. Создай аккаунт на экране входа, и он
          появится здесь.
        </Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 8 }}>
      {users.map((account) => {
        const record = savedFor(account.username);
        const password = record ? revealed[record.id] : undefined;
        const current = currentUser?.id === account.id;
        const joined = new Date(account.createdAt || Date.now()).toLocaleDateString('ru-RU', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        });
        return (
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
              borderColor: current ? 'var(--accent-line)' : colors.border,
              backgroundColor: current ? 'var(--accent-soft)' : colors.surface,
            }}
          >
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 9,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: current ? 'rgba(255,255,255,0.14)' : 'var(--accent-soft)',
              }}
            >
              <Text style={{ color: colors.lilac, fontSize: 12, fontWeight: '700' }}>
                {(account.displayName || account.username).slice(0, 1).toUpperCase()}
              </Text>
            </View>

            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text numberOfLines={1} style={{ color: colors.text, fontSize: 12.5, fontWeight: '600' }}>
                  {busy === account.id ? 'Входим…' : account.displayName || account.username}
                </Text>
                {account.role === 'developer' ? (
                  <ShieldCheck size={12} color={colors.gold} strokeWidth={2} />
                ) : null}
                {current ? (
                  <View
                    style={{
                      paddingHorizontal: 6,
                      height: 16,
                      borderRadius: 5,
                      backgroundColor: 'rgba(255,255,255,0.1)',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ color: colors.lilac, fontSize: 8, fontWeight: '700', letterSpacing: 0.6 }}>ЭТО ВЫ</Text>
                  </View>
                ) : null}
              </View>
              <Text numberOfLines={1} style={{ color: colors.textFaint, fontSize: 10, marginTop: 2 }}>
                {password ? `@${account.username} · пароль: ${password}` : `@${account.username} · зарегистрирован ${joined}`}
              </Text>
            </View>

            {record ? (
              <>
                <Pressable
                  onPress={() => void signIn(account)}
                  disabled={!!busy}
                  className="no-drag"
                  accessibilityLabel={`Войти как ${account.username}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    paddingHorizontal: 9,
                    height: 26,
                    borderRadius: 8,
                    backgroundColor: 'var(--accent-soft)',
                    borderWidth: 1,
                    borderColor: 'var(--accent-line)',
                  }}
                >
                  <LogIn size={11} color={colors.lilac} />
                  <Text style={{ color: colors.lilac, fontSize: 10, fontWeight: '650' }}>Войти</Text>
                </Pressable>
                <Pressable
                  onPress={() => void reveal(account)}
                  className="no-drag"
                  accessibilityLabel={password ? 'Скрыть пароль' : 'Показать пароль'}
                  style={{ padding: 6, borderRadius: 8 }}
                >
                  {password ? <EyeOff size={14} color={colors.textFaint} /> : <Eye size={14} color={colors.textFaint} />}
                </Pressable>
                <Pressable
                  onPress={() => void forget(account)}
                  className="no-drag"
                  accessibilityLabel='Забыть сохранённый пароль'
                  style={{ padding: 6, borderRadius: 8 }}
                >
                  <Trash2 size={14} color={colors.textFaint} />
                </Pressable>
              </>
            ) : (
              <Text style={{ color: colors.textFaint, fontSize: 9.5, textAlign: 'right', maxWidth: 130 }}>
                пароль не сохранён
              </Text>
            )}
          </View>
        );
      })}
      {error ? <Text style={{ color: colors.danger, fontSize: 11 }}>{error}</Text> : null}
      <Text style={{ color: colors.textFaint, fontSize: 9.5, lineHeight: 15 }}>
        Все зарегистрированные аккаунты этого компьютера. Пароли зашифрованы через Windows и хранятся только здесь.
      </Text>
    </View>
  );
}
