import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { DEFAULT_IDENTITY, type AvatarId, type PersonalIdentity } from '@/services/personalIdentity';
import { makeMeta, resolveProfileRecord, type ProfileOrigin, type ProfileRecord } from '@/services/personalMemory';
import { loadIdentity, loadProfile, saveIdentity, setProfile } from '@/services/storage';
import type { ProfileType } from '@/types';

const NO_PROFILE = resolveProfileRecord(null, null);

interface ProfileContextValue {
  profile: ProfileType;
  /** Where the profile came from (screening / manual / unknown) and whether it is indicative or self-reported. */
  record: ProfileRecord;
  /** True when the user has explicitly picked (or skipped to) a profile. */
  hasProfile: boolean;
  ready: boolean;
  identity: PersonalIdentity;
  updateIdentity: (displayName: string, avatarId: AvatarId) => Promise<void>;
  /** `origin` defaults to a manual pick; the screening passes its own so the provenance is kept. */
  updateProfile: (profile: ProfileType, origin?: ProfileOrigin) => Promise<void>;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [record, setRecord] = useState<ProfileRecord>(NO_PROFILE);
  const [hasProfile, setHasProfile] = useState(false);
  const [ready, setReady] = useState(false);
  const [identity, setIdentity] = useState(DEFAULT_IDENTITY);

  useEffect(() => {
    void Promise.allSettled([loadProfile(), loadIdentity()]).then(([profileResult, identityResult]) => {
      if (profileResult.status === 'fulfilled') {
        const { stored, record: loaded } = profileResult.value;
        if (stored) {
          setRecord(loaded);
          setHasProfile(true);
        }
      }
      if (identityResult.status === 'fulfilled') setIdentity(identityResult.value);
      setReady(true);
    });
  }, []);

  const updateIdentity = useCallback(async (displayName: string, avatarId: AvatarId) => {
    setIdentity(await saveIdentity(displayName, avatarId));
  }, []);

  const updateProfile = useCallback(async (next: ProfileType, origin: ProfileOrigin = { source: 'manual' }) => {
    const meta = makeMeta(next, origin, Date.now());
    await setProfile(next, meta);
    setRecord(resolveProfileRecord(next, meta));
    setHasProfile(true);
  }, []);

  const value = useMemo(
    () => ({ profile: record.profile, record, hasProfile, ready, updateProfile, identity, updateIdentity }),
    [record, hasProfile, ready, updateProfile, identity, updateIdentity],
  );
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileContextValue {
  const value = useContext(ProfileContext);
  if (!value) throw new Error('useProfile must be used inside ProfileProvider');
  return value;
}
