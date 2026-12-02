import Ionicons from '@expo/vector-icons/Ionicons';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';

import { Button } from '@/components/Button';
import { Illustration } from '@/components/Illustration';
import { useProfile } from '@/components/ProfileProvider';
import { Screen } from '@/components/Screen';
import { TargetBox } from '@/components/TargetBox';
import { DIGITAL_IMAGE_NOTE } from '@/constants/notes';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import { BerwarnaNative } from '@/modules/berwarna-native';
import { centerBoxInRect, containBoxToRoi, containRect, type Box, type Size } from '@/services/roi';
import { measureSubject } from '@/services/scan';
import { isCompareSlot, setCompareSlot, setCurrentPhoto } from '@/services/session';

/** Same limit as camera photos: plenty for a region average, and keeps decoding fast. */
const MAX_ANALYSIS_SIDE = 1280;
const GUIDE_FRACTION = 0.3;
const NUDGE = 0.08; // TalkBack "geser" step, as a fraction of the shown image

interface Picked {
  uri: string;
  width: number;
  height: number;
}

export default function InspectScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { height: windowHeight } = useWindowDimensions();
  const { target } = useLocalSearchParams<{ target?: string }>();
  const { profile } = useProfile();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [container, setContainer] = useState<Size | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rect = picked && container ? containRect(container, picked) : null;

  const placeBoxAtCenter = (c: Size, image: Size) => {
    const r = containRect(c, image);
    const size = Math.round(Math.min(c.width, c.height) * GUIDE_FRACTION);
    setBox(centerBoxInRect(r.left + r.width / 2, r.top + r.height / 2, size, r));
  };

  const pick = async () => {
    setError(null);
    let result: ImagePicker.ImagePickerResult;
    try {
      // System photo picker: no storage permission needed.
      result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: false });
    } catch {
      setError('Galeri tidak dapat dibuka. Periksa izin aplikasi lalu coba lagi.');
      return;
    }
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return; // cancelled: stay where we are
    setBusy(true);
    try {
      // Decoding through the manipulator applies EXIF orientation; PNG keeps the pixels lossless.
      let image = await ImageManipulator.manipulate(asset.uri).renderAsync();
      if (Math.max(image.width, image.height) > MAX_ANALYSIS_SIDE) {
        const context = ImageManipulator.manipulate(asset.uri);
        context.resize(image.width >= image.height ? { width: MAX_ANALYSIS_SIDE, height: null } : { width: null, height: MAX_ANALYSIS_SIDE });
        image = await context.renderAsync();
      }
      const saved = await image.saveAsync({ format: SaveFormat.PNG });
      await BerwarnaNative.flattenOnWhite(decodeURIComponent(saved.uri.replace(/^file:\/\//, '')));
      const next = { uri: saved.uri, width: saved.width, height: saved.height };
      setPicked(next);
      if (container) placeBoxAtCenter(container, next);
    } catch {
      setError('Gambar ini tidak dapat dibuka. Pilih foto atau screenshot lain (JPG, PNG, WebP, atau HEIC).');
    } finally {
      setBusy(false);
    }
  };

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setContainer({ width, height });
    if (picked) placeBoxAtCenter({ width, height }, picked);
  };

  const moveBox = (event: GestureResponderEvent) => {
    if (!rect || !box) return;
    setBox(centerBoxInRect(event.nativeEvent.locationX, event.nativeEvent.locationY, box.size, rect));
  };

  const nudge = (event: AccessibilityActionEvent) => {
    if (!rect || !box) return;
    const dx = { left: -1, right: 1 }[event.nativeEvent.actionName] ?? 0;
    const dy = { up: -1, down: 1 }[event.nativeEvent.actionName] ?? 0;
    const cx = box.x + box.size / 2 + dx * rect.width * NUDGE;
    const cy = box.y + box.size / 2 + dy * rect.height * NUDGE;
    setBox(centerBoxInRect(cx, cy, box.size, rect));
  };

  const analyze = async () => {
    if (!picked || !box || !container || busy) return;
    const photo = { ...picked, roi: containBoxToRoi(box, container, picked), source: 'gallery' as const };
    if (isCompareSlot(target)) {
      setBusy(true);
      try {
        const subject = await measureSubject(photo, profile);
        // Closed while measuring: don't fill the slot, and don't pop a second screen.
        if (!navigation.isFocused()) return;
        setCompareSlot(target, subject);
        router.back();
      } catch {
        setError('Warna tidak dapat diukur dari gambar ini. Pilih gambar lain.');
      } finally {
        setBusy(false);
      }
      return;
    }
    setCurrentPhoto(photo);
    router.push('/result');
  };

  const header = (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Kembali"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
        style={styles.back}
      >
        <Ionicons name="arrow-back" size={24} color={colors.ink} />
      </Pressable>
      <Text style={type.heading} accessibilityRole="header">
        Periksa gambar
      </Text>
    </View>
  );

  const errorBox = error ? (
    <View style={styles.errorBox} accessibilityLiveRegion="assertive">
      <Ionicons name="alert-circle-outline" size={22} color={colors.error} />
      <Text style={[type.body, styles.flex]}>{error}</Text>
    </View>
  ) : null;

  if (!picked) {
    return (
      <Screen footer={<Button label="Pilih gambar" icon="images-outline" loading={busy} onPress={pick} />}>
        {header}
        <Illustration name="onboardingScan" size={220} />
        <Text style={type.hero}>Periksa gambar</Text>
        <Text style={type.bodySecondary}>Pilih foto atau screenshot untuk mengetahui warna di dalamnya.</Text>
        {errorBox}
        <View style={styles.note}>
          <Ionicons name="information-circle-outline" size={20} color={colors.ink} />
          <Text style={[type.caption, styles.flex]}>{DIGITAL_IMAGE_NOTE}</Text>
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <>
          <Button
            label={isCompareSlot(target) ? `Pakai untuk benda ${target.toUpperCase()}` : 'Kenali warna'}
            icon="color-palette-outline"
            loading={busy}
            disabled={!box}
            onPress={analyze}
          />
          <Button label="Pilih gambar lain" variant="secondary" icon="images-outline" disabled={busy} onPress={pick} />
        </>
      }
    >
      {header}
      <Text style={[type.body, type.strong]}>Sentuh bagian gambar yang ingin kamu ketahui warnanya.</Text>
      <Pressable
        onLayout={onLayout}
        onPress={moveBox}
        style={[styles.viewport, { height: Math.max(280, Math.min(windowHeight * 0.55, 560)) }]}
        accessibilityRole="adjustable"
        accessibilityLabel="Gambar pilihanmu dengan kotak bidik. Sentuh untuk memindahkan kotak, atau gunakan tindakan geser."
        accessibilityActions={[
          { name: 'up', label: 'Geser kotak ke atas' },
          { name: 'down', label: 'Geser kotak ke bawah' },
          { name: 'left', label: 'Geser kotak ke kiri' },
          { name: 'right', label: 'Geser kotak ke kanan' },
        ]}
        onAccessibilityAction={nudge}
      >
        <Image source={{ uri: picked.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
        {box ? <TargetBox box={box} /> : null}
      </Pressable>
      {errorBox}
      <View style={styles.note}>
        <Ionicons name="information-circle-outline" size={20} color={colors.ink} />
        <Text style={[type.caption, styles.flex]}>{DIGITAL_IMAGE_NOTE}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', marginLeft: -spacing.sm },
  viewport: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#1A1A1A' },
  note: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface },
  errorBox: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.warningSurface },
  flex: { flex: 1 },
});
