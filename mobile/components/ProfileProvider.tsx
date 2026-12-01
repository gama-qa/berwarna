import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { getProfile, setProfile } from '@/services/storage';
import type { ProfileType } from '@/types';

interface ProfileContextValue {
  profile: ProfileType;
  /** True when the user has explicitly picked (or skipped to) a profile. */
  hasProfile: boolean;
  ready: boolean;
  updateProfile: (profile: ProfileType) => Promise<void>;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profile, setProfileState] = useState<ProfileType>('unknown');
  const [hasProfile, setHasProfile] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    getProfile()
      .then((stored) => {
        if (stored) {
          setProfileState(stored);
          setHasProfile(true);
        }
      })
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, []);

  const updateProfile = useCallback(async (next: ProfileType) => {
    setProfileState(next);
    setHasProfile(true);
    await setProfile(next);
  }, []);

  const value = useMemo(() => ({ profile, hasProfile, ready, updateProfile }), [profile, hasProfile, ready, updateProfile]);
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileContextValue {
  const value = useContext(ProfileContext);
  if (!value) throw new Error('useProfile must be used inside ProfileProvider');
  return value;
}
