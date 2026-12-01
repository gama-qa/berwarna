import AsyncStorage from '@react-native-async-storage/async-storage';

import type { HistoryItem, ProfileType } from '@/types';

const KEYS = {
  profile: 'berwarna.profile.v1',
  onboarded: 'berwarna.onboarded.v1',
  history: 'berwarna.history.v1',
  serverUrl: 'berwarna.serverUrl.v1',
} as const;

const MAX_HISTORY = 50;
const VALID_PROFILES: ProfileType[] = ['protan', 'deutan', 'tritan', 'normal', 'unknown'];

export async function getProfile(): Promise<ProfileType | null> {
  const value = await AsyncStorage.getItem(KEYS.profile);
  return value && (VALID_PROFILES as string[]).includes(value) ? (value as ProfileType) : null;
}

export async function setProfile(profile: ProfileType): Promise<void> {
  await AsyncStorage.setItem(KEYS.profile, profile);
}

export async function isOnboarded(): Promise<boolean> {
  return (await AsyncStorage.getItem(KEYS.onboarded)) === 'true';
}

export async function setOnboarded(): Promise<void> {
  await AsyncStorage.setItem(KEYS.onboarded, 'true');
}

export async function getHistory(): Promise<HistoryItem[]> {
  const raw = await AsyncStorage.getItem(KEYS.history);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryItem[]) : [];
  } catch {
    return [];
  }
}

export async function addHistoryItem(item: HistoryItem): Promise<void> {
  const current = await getHistory();
  const next = [item, ...current.filter((existing) => existing.id !== item.id)].slice(0, MAX_HISTORY);
  await AsyncStorage.setItem(KEYS.history, JSON.stringify(next));
}

export async function clearHistory(): Promise<void> {
  await AsyncStorage.removeItem(KEYS.history);
}

/** Optional override for the backend URL, so a changed Wi-Fi IP doesn't need a rebuild. */
export async function getServerUrlOverride(): Promise<string | null> {
  return AsyncStorage.getItem(KEYS.serverUrl);
}

export async function setServerUrlOverride(url: string | null): Promise<void> {
  if (url) await AsyncStorage.setItem(KEYS.serverUrl, url);
  else await AsyncStorage.removeItem(KEYS.serverUrl);
}
