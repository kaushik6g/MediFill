import * as SecureStore from 'expo-secure-store';

// Supabase sessions can exceed the native secure-store value limit. Write to
// alternating slots so a restart during token refresh leaves a readable session.
const keyFor = (key: string) => 'session.' + key.replace(/[^a-zA-Z0-9._-]/g, '_');
async function manifest(key: string) {
  const raw = await SecureStore.getItemAsync(key);
  return raw ? JSON.parse(raw) as { slot: number; count: number } : null;
}

async function removeParts(key: string, old: Awaited<ReturnType<typeof manifest>>) {
  if (!old) return;
  for (let i = 0; i < old.count; i++) {
    await SecureStore.deleteItemAsync(key + '.' + old.slot + '.' + i);
  }
}

export const sessionStorage = {
  async getItem(name: string) {
    const key = keyFor(name);
    const saved = await manifest(key);
    if (!saved) return null;
    let result = '';
    for (let i = 0; i < saved.count; i++) {
      const part = await SecureStore.getItemAsync(key + '.' + saved.slot + '.' + i);
      if (part === null) return null;
      result += part;
    }
    return result;
  },
  async setItem(name: string, value: string) {
    const key = keyFor(name);
    const old = await manifest(key);
    const slot = old?.slot === 1 ? 0 : 1;
    const parts = value.match(/[\s\S]{1,450}/gu) ?? [];
    for (let i = 0; i < parts.length; i++) {
      await SecureStore.setItemAsync(key + '.' + slot + '.' + i, parts[i]);
    }
    await SecureStore.setItemAsync(key, JSON.stringify({ slot, count: parts.length }));
    await removeParts(key, old);
  },
  async removeItem(name: string) {
    const key = keyFor(name);
    const old = await manifest(key);
    await SecureStore.deleteItemAsync(key);
    await removeParts(key, old);
  },
};
