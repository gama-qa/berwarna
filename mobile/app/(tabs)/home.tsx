import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/Button';
import { Avatar } from '@/components/Avatar';
import { CollectionCard } from '@/components/CollectionCard';
import { Illustration } from '@/components/Illustration';
import { useProfile } from '@/components/ProfileProvider';
import { Screen } from '@/components/Screen';
import { Wordmark } from '@/components/Wordmark';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { resolveAiSource, useLaptopStatus } from '@/services/aiSource';
import { useModelState } from '@/services/modelManager';
import { useLibrary } from '@/services/library';
import { startCompare } from '@/services/session';

export default function HomeScreen() {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  // Leave room for the full wordmark and the Profile label at the current text size.
  const showProfileLabel = width >= 270 + spacing.xxl * fontScale;
  const { identity } = useProfile();
  const model = useModelState();
  const library = useLibrary();
  // Newest collections first, at most two cards; "Semua benda" when there are none yet.
  const previews = library
    ? library.collections.length > 0
      ? [...library.collections]
          .reverse()
          .slice(0, 2)
          .map((c) => ({ id: c.id, name: c.name, items: library.objects.filter((o) => o.collectionId === c.id) }))
      : [{ id: 'all', name: 'Semua benda', items: library.objects }]
    : [];

  const { status: laptop, checking } = useLaptopStatus(true);
  const ai =
    laptop?.ready
      ? { kind: 'laptop', title: 'AI di laptop siap', caption: 'Terhubung ke laptop di jaringan yang sama.' }
      : model.status === 'ready'
        ? { kind: 'local', title: 'AI di ponsel siap', caption: 'Berjalan di ponselmu, juga tanpa internet.' }
        : checking || laptop === null
          ? { kind: 'checking', title: 'Memeriksa AI di laptop…', caption: 'Warna tetap bisa dikenali tanpa AI.' }
          : laptop.reachable && laptop.ready === null
            ? { kind: 'unknown', title: 'Kesiapan AI belum terverifikasi', caption: 'Ketuk untuk melihat koneksi ke laptop.' }
            : { kind: 'none', title: 'AI belum tersedia', caption: 'Lihat pilihan AI di ponsel. Warna tetap bisa dikenali tanpa AI.' };

  return (
    <Screen edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Wordmark />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Buka profil"
          onPress={() => router.navigate('/settings')}
          style={({ pressed }) => [styles.profileChip, !showProfileLabel && styles.compactProfileChip, pressed && styles.pressed]}
        >
          <Avatar id={identity.avatarId} size={36} decorative />
          {showProfileLabel ? <Text style={[type.caption, type.strong, styles.chipText]} numberOfLines={1}>Profil</Text> : null}
        </Pressable>
      </View>

      <View style={styles.intro}>
        <Text style={type.label}>{identity.displayName ? `Halo, ${identity.displayName}.` : 'Teman warnamu sehari-hari.'}</Text>
        <Text style={type.display} accessibilityRole="header">
          Apa warna benda di sekitarmu?
        </Text>
      </View>

      <View style={styles.hero}>
        <Illustration name="homeHero" size={210} style={styles.heroArt} />
        <Text style={[type.section, styles.heroTitle]}>Arahkan, potret, dan dengar nama warnanya.</Text>
        <Button
          label="Pindai warna"
          icon="scan"
          variant="dark"
          onPress={() => router.push('/object-scan')}
          accessibilityHint="Membuka kamera untuk memotret satu benda, lalu AI menjelaskan warnanya"
        />
      </View>

      <View style={styles.shortcuts}>
        <Shortcut
          title="Bandingkan"
          subtitle="Cek dua warna"
          accent={colors.lavender}
          layers={[colors.sky, colors.peach]}
          onPress={() => {
            startCompare();
            router.push('/compare');
          }}
        />
        <Shortcut
          title="Dari galeri"
          subtitle="Periksa gambar"
          accent={colors.sage}
          layers={[colors.primary, colors.lavender]}
          icon="image-outline"
          onPress={() => router.push('/inspect')}
        />
      </View>

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={type.section} accessibilityRole="header">
            Koleksi warnamu
          </Text>
          {library && library.objects.length + library.collections.length > 0 ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Lihat semua koleksi" onPress={() => router.navigate({ pathname: '/library', params: { view: 'collections' } })} style={styles.linkButton}>
              <Text style={styles.link}>Lihat semua</Text>
            </Pressable>
          ) : null}
        </View>
        {library && library.objects.length + library.collections.length > 0 ? (
          <View style={styles.list}>
            {previews.map((entry, i) => (
              <CollectionCard
                key={entry.id}
                name={entry.name}
                items={entry.items}
                accent={[colors.lavender, colors.sage][i % 2]!}
                onPress={() => router.push(`/collection/${entry.id}`)}
              />
            ))}
          </View>
        ) : (
          <View style={styles.empty}>
            <View style={styles.emptySwatches} accessible={false} importantForAccessibility="no-hide-descendants">
              <View style={[styles.emptySwatch, { backgroundColor: colors.sky }]} />
              <View style={[styles.emptySwatch, styles.emptySwatchMid, { backgroundColor: colors.peach }]} />
              <View style={[styles.emptySwatch, { backgroundColor: colors.sage }]} />
            </View>
            <View style={styles.flex}>
              <Text style={type.heading}>Belum ada benda tersimpan.</Text>
              <Text style={type.caption}>Setelah memindai, ketuk “Simpan ke koleksi” untuk mengingat warnanya.</Text>
            </View>
          </View>
        )}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${ai.title}. ${ai.caption}`}
        onPress={() => {
          if (ai.kind === 'none') {
            if (model.status === 'downloading' || model.status === 'paused' || model.status === 'verifying' || model.status === 'initializing') {
              router.push({ pathname: '/model-setup', params: { from: 'settings' } });
            } else void resolveAiSource(true);
          } else router.push('/ai-connection');
        }}
        style={({ pressed }) => [styles.aiRow, pressed && styles.pressed]}
      >
        <Ionicons name={ai.kind === 'none' ? 'color-palette-outline' : 'sparkles-outline'} size={20} color={colors.ink} />
        <View style={styles.flex}>
          <Text style={[type.caption, type.strong, { color: colors.ink }]}>{ai.title}</Text>
          <Text style={type.caption}>{ai.caption}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
      </Pressable>
    </Screen>
  );
}

/** Secondary feature tile: a pastel block with a small layered-swatch composition, not a lone icon. */
function Shortcut({
  title,
  subtitle,
  accent,
  layers,
  icon = 'git-compare-outline',
  onPress,
}: {
  title: string;
  subtitle: string;
  accent: string;
  layers: [string, string];
  icon?: ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
      onPress={onPress}
      style={({ pressed }) => [styles.shortcut, { backgroundColor: accent }, pressed && styles.pressed]}
    >
      <View style={styles.layers} importantForAccessibility="no-hide-descendants">
        <View style={[styles.layer, { backgroundColor: layers[0], transform: [{ rotate: '-10deg' }] }]} />
        <View style={[styles.layer, styles.layerFront, { backgroundColor: layers[1] }]}>
          <Ionicons name={icon} size={18} color={colors.ink} />
        </View>
      </View>
      <View>
        <Text style={type.heading}>{title}</Text>
        <Text style={[type.caption, { color: colors.ink }]}>{subtitle}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  profileChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    flexShrink: 1,
    paddingLeft: spacing.xs,
    paddingRight: spacing.ms,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  compactProfileChip: { justifyContent: 'center', paddingHorizontal: spacing.xs },
  chipText: { color: colors.ink, flexShrink: 1 },
  pressed: { opacity: 0.75 },
  intro: { gap: spacing.sm, marginTop: spacing.sm },
  hero: {
    backgroundColor: colors.primary,
    borderRadius: radius.xl,
    padding: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.md,
    overflow: 'hidden',
  },
  heroArt: { alignSelf: 'flex-end', marginRight: -spacing.md, marginBottom: -spacing.md },
  heroTitle: { color: colors.primaryText, maxWidth: 300 },
  section: { gap: spacing.md, marginTop: spacing.sm },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  list: { gap: spacing.ms },
  shortcuts: { flexDirection: 'row', gap: spacing.ms },
  shortcut: { flex: 1, minHeight: 132, padding: spacing.md, borderRadius: radius.lg, justifyContent: 'space-between', gap: spacing.md },
  layers: { width: 64, height: 44 },
  layer: { position: 'absolute', left: 0, top: 2, width: 40, height: 40, borderRadius: radius.sm, borderWidth: 2, borderColor: 'rgba(255,255,255,0.7)', opacity: 0.85 },
  layerFront: { left: 20, top: 4, opacity: 0.95, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 14px -6px rgba(25,25,25,0.35)' },
  linkButton: { minHeight: MIN_TOUCH, justifyContent: 'center', paddingLeft: spacing.sm },
  link: { ...type.body, ...type.strong, textDecorationLine: 'underline' },
  empty: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  emptySwatches: { flexDirection: 'row' },
  emptySwatch: { width: 30, height: 44, borderRadius: radius.sm, borderWidth: 2, borderColor: colors.canvas },
  emptySwatchMid: { marginHorizontal: -10, transform: [{ rotate: '-8deg' }] },
  aiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.ms,
    minHeight: MIN_TOUCH,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  flex: { flex: 1 },
});
