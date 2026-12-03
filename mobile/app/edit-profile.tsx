import { useRouter } from 'expo-router';

import { IdentityForm } from '@/components/IdentityForm';
import { useProfile } from '@/components/ProfileProvider';
import { Screen } from '@/components/Screen';

export default function EditProfileScreen() {
  const router = useRouter();
  const { identity, ready, updateIdentity } = useProfile();
  const close = () => (router.canGoBack() ? router.back() : router.replace('/settings'));
  if (!ready) return <Screen>{null}</Screen>;

  return (
    <IdentityForm
      identity={identity}
      onBack={close}
      onSave={async (name, avatarId) => {
        await updateIdentity(name, avatarId);
        close();
      }}
    />
  );
}
