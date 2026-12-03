import AsyncStorage from '@react-native-async-storage/async-storage';

import { parseIdentity, resolveAvatarId, validateDisplayName, type PersonalIdentity } from '@/services/personalIdentity';
import { parseProfileMeta, resolveProfileRecord, type ProfileMeta, type ProfileRecord } from '@/services/personalMemory';
import type { HistoryItem, ProfileType } from '@/types';

const KEYS = {
  profile: 'berwarna.profile.v1',
  profileMeta: 'berwarna.profilemeta.v1',
  identity: 'berwarna.identity.v1',
  onboarded: 'berwarna.onboarded.v1',
  history: 'berwarna.history.v1',
  modelSetupSeen: 'berwarna.modelSetupSeen.v1',
} as const;
// The AI model's install state lives in services/modelManager.ts ('berwarna.model.v1').
// Removing the model never touches the keys above.

const MAX_HISTORY = 50;
const VALID_PROFILES: ProfileType[] = ['protan', 'deutan', 'tritan', 'normal', 'unknown'];

export async function getProfile(): Promise<ProfileType | null> {
  const value = await AsyncStorage.getItem(KEYS.profile);
  return value && (VALID_PROFILES as string[]).includes(value) ? (value as ProfileType) : null;
}

/** Profile string (unchanged format) + its provenance, written together. */
export async function setProfile(profile: ProfileType, meta: ProfileMeta): Promise<void> {
  await AsyncStorage.multiSet([
    [KEYS.profileMeta, JSON.stringify(meta)],
    [KEYS.profile, profile],
  ]);
}

/** `stored` is null when the user has never picked or skipped; `record` is always usable. */
export async function loadProfile(): Promise<{ stored: ProfileType | null; record: ProfileRecord }> {
  const stored = await getProfile();
  const meta = parseProfileMeta(await AsyncStorage.getItem(KEYS.profileMeta), stored);
  return { stored, record: resolveProfileRecord(stored, meta) };
}

export async function loadIdentity(): Promise<PersonalIdentity> {
  return parseIdentity(await AsyncStorage.getItem(KEYS.identity));
}

export async function saveIdentity(displayName: string, avatarId: string): Promise<PersonalIdentity> {
  const error = validateDisplayName(displayName);
  if (error) throw new Error(error);
  const identity: PersonalIdentity = {
    displayName: displayName.trim(),
    avatarId: resolveAvatarId(avatarId),
    profileSetupCompleted: true,
    updatedAt: Date.now(),
  };
  await AsyncStorage.setItem(KEYS.identity, JSON.stringify(identity));
  return identity;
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
  // Unreadable history reads as empty; keep a copy before this write replaces it.
  const raw = current.length === 0 ? await AsyncStorage.getItem(KEYS.history) : null;
  if (raw && raw !== '[]') await AsyncStorage.setItem(`${KEYS.history}.backup`, raw);
  const next = [item, ...current.filter((existing) => existing.id !== item.id)].slice(0, MAX_HISTORY);
  await AsyncStorage.setItem(KEYS.history, JSON.stringify(next));
}

export async function clearHistory(): Promise<void> {
  await AsyncStorage.removeItem(KEYS.history);
}

/** True once the user has seen the AI model setup screen (installed or skipped). */
export async function isModelSetupSeen(): Promise<boolean> {
  return (await AsyncStorage.getItem(KEYS.modelSetupSeen)) === 'true';
}

export async function setModelSetupSeen(): Promise<void> {
  await AsyncStorage.setItem(KEYS.modelSetupSeen, 'true');
}
