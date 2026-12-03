export const AVATAR_IDS = ['sunny', 'moss', 'bloom', 'cloud', 'peach', 'prism', 'orbit', 'pebble'] as const;
export type AvatarId = (typeof AVATAR_IDS)[number];
export const DEFAULT_AVATAR_ID = AVATAR_IDS[0];
export const MAX_DISPLAY_NAME_LENGTH = 30;

export interface PersonalIdentity {
  displayName: string;
  avatarId: AvatarId;
  profileSetupCompleted: boolean;
  updatedAt?: number;
}

export const DEFAULT_IDENTITY: PersonalIdentity = {
  displayName: '',
  avatarId: DEFAULT_AVATAR_ID,
  profileSetupCompleted: false,
};

export function resolveAvatarId(value: unknown): AvatarId {
  return AVATAR_IDS.find((id) => id === value) ?? DEFAULT_AVATAR_ID;
}

export function validateDisplayName(value: string): string | null {
  const name = value.trim();
  if (Array.from(name).length > MAX_DISPLAY_NAME_LENGTH) return 'Nama panggilan maksimal 30 karakter.';
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(name)) return 'Tulis nama panggilan dalam satu baris.';
  return null;
}

export function parseIdentity(raw: string | null): PersonalIdentity {
  try {
    const value = raw ? JSON.parse(raw) : null;
    if (!value || typeof value !== 'object') return DEFAULT_IDENTITY;
    return {
      displayName: typeof value.displayName === 'string' && !validateDisplayName(value.displayName) ? value.displayName.trim() : '',
      avatarId: resolveAvatarId(value.avatarId),
      profileSetupCompleted: value.profileSetupCompleted === true,
      ...(typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt) ? { updatedAt: value.updatedAt } : {}),
    };
  } catch {
    return DEFAULT_IDENTITY;
  }
}

export function startupRoute(onboarded: boolean, hasProfile: boolean, identityCompleted: boolean) {
  if (hasProfile) return '/home';
  return onboarded || identityCompleted ? '/screening' : '/onboarding';
}
