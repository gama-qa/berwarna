import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { makeMeta, resolveProfileRecord, type ProfileOrigin, type ProfileRecord } from '@/services/personalMemory';
import { loadProfile, setProfile } from '@/services/storage';
import type { ProfileType } from '@/types';

const NO_PROFILE = resolveProfileRecord(null, null);

interface ProfileContextValue {
  profile: ProfileType;
  /** Where the profile came from (screening / manual / unknown) and whether it is indicative or self-reported. */
  record: ProfileRecord;
  /** True when the user has explicitly picked (or skipped to) a profile. */
  hasProfile: boolean;
  ready: boolean;
  /** `origin` defaults to a manual pick; the screening passes its own so the provenance is kept. */
  updateProfile: (profile: ProfileType, origin?: ProfileOrigin) => Promise<void>;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [record, setRecord] = useState<ProfileRecord>(NO_PROFILE);
  const [hasProfile, setHasProfile] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadProfile()
      .then(({ stored, record: loaded }) => {
        if (stored) {
          setRecord(loaded);
          setHasProfile(true);
        }
      })
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, []);

  const updateProfile = useCallback(async (next: ProfileType, origin: ProfileOrigin = { source: 'manual' }) => {
    const meta = makeMeta(next, origin, Date.now());
    setRecord(resolveProfileRecord(next, meta));
    setHasProfile(true);
    await setProfile(next, meta);
  }, []);

  const value = useMemo(
    () => ({ profile: record.profile, record, hasProfile, ready, updateProfile }),
    [record, hasProfile, ready, updateProfile],
  );
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileContextValue {
  const value = useContext(ProfileContext);
  if (!value) throw new Error('useProfile must be used inside ProfileProvider');
  return value;
}
