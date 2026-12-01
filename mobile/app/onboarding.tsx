import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Illustration } from '@/components/Illustration';
import { Screen } from '@/components/Screen';
import { Wordmark } from '@/components/Wordmark';
import { colors, spacing, type } from '@/constants/theme';
import { setOnboarded } from '@/services/storage';

const POINTS: { icon: ComponentProps<typeof Ionicons>['name']; title: string; body: string }[] = [
  {
    icon: 'scan-outline',
    title: 'Mengenali warna benda dengan lebih mudah.',
    body: 'Arahkan kamera ke pakaian, sepatu, perabot, kemasan makanan, atau barang apa pun.',
  },
  {
    icon: 'checkmark-done-outline',
    title: 'Mengurangi keraguan saat memilih barang.',
    body: 'Kamu mendapatkan nama warna yang jelas, tidak hanya contoh warnanya.',
  },
  {
    icon: 'person-outline',
    title: 'Mendapatkan informasi warna sesuai kebutuhan penglihatan.',
    body: 'Penjelasan disesuaikan dengan profil penglihatan warna yang kamu pilih.',
  },
];

export default function OnboardingScreen() {
  const router = useRouter();

  const start = async () => {
    await setOnboarded().catch(() => undefined);
    router.replace('/screening');
  };

  return (
    <Screen footer={<Button label="Mulai" icon="arrow-forward" onPress={start} />}>
      <Wordmark size={26} />
      <Illustration name="opening" size={240} />
      <Text style={styles.headline} accessibilityRole="header">
        Kenali warna benda di sekitarmu dengan lebih yakin.
      </Text>
      <View style={styles.list}>
        {POINTS.map((point, index) => (
          <View key={point.title} style={styles.point} accessible accessibilityLabel={`${point.title} ${point.body}`}>
            <Text style={styles.number}>{String(index + 1).padStart(2, '0')}</Text>
            <View style={styles.pointText}>
              <View style={styles.pointTitleRow}>
                <Ionicons name={point.icon} size={20} color={colors.text} />
                <Text style={styles.pointTitle}>{point.title}</Text>
              </View>
              <Text style={type.bodySecondary}>{point.body}</Text>
            </View>
          </View>
        ))}
      </View>
      <Text style={type.caption}>
        Berwarna membantu kehidupan sehari-hari yang lebih mandiri bagi orang dengan defisiensi penglihatan warna.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  headline: { ...type.display, marginTop: spacing.md },
  list: { gap: spacing.lg, marginTop: spacing.sm },
  point: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  number: { ...type.label, fontSize: 14, minWidth: 24 },
  pointText: { flex: 1, gap: spacing.xs },
  pointTitleRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  pointTitle: { ...type.heading, flex: 1 },
});
