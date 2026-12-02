import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { QualityBadge } from '@/components/QualityBadge';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import type { LiveRegion } from '@/services/liveRegions';
import type { Size } from '@/services/roi';

const CHIP_WIDTH = 168;

/** Regions the user can see: those whose label has been consistent long enough (or is flagged unclear). */
export const visibleRegions = (regions: LiveRegion[]) => regions.filter((r) => r.label.state !== 'unavailable');

const nameOf = (r: LiveRegion) => (r.label.result ? r.label.result.color_name : 'Kurang jelas');

/**
 * One label per region, placed on a cell of the region itself; the box of the SELECTED region only. A region box is
 * the extent of a group of similar-colored cells, not an object outline: boxes of wrapped-around regions overlap and
 * would read as objects, so unselected regions get a label and no box. State is carried by icon and text
 * (selected = check icon + thick outline, unclear = warning icon).
 */
export function RegionOverlay({
  regions,
  container,
  selectedId,
  onSelect,
}: {
  regions: LiveRegion[];
  container: Size;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {regions.map((r) => {
        const selected = r.trackingId === selectedId;
        const left = Math.min(Math.max(r.centroid.x * container.width - CHIP_WIDTH / 2, 4), container.width - CHIP_WIDTH - 4);
        return (
          <View key={r.trackingId} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
            {selected ? (
              <View
                pointerEvents="none"
                style={[
                  styles.box,
                  {
                    left: r.bounds.x * container.width,
                    top: r.bounds.y * container.height,
                    width: r.bounds.width * container.width,
                    height: r.bounds.height * container.height,
                  },
                ]}
              />
            ) : null}
            <View pointerEvents="box-none" style={[styles.chipWrap, { left, top: Math.max(r.centroid.y * container.height - 18, 4) }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${nameOf(r)}, wilayah warna, perkiraan. ${selected ? 'Dipilih.' : 'Ketuk untuk memilih.'}`}
                onPress={() => onSelect(r.trackingId)}
                hitSlop={8}
                style={[styles.chip, selected && styles.chipSelected]}
              >
                <Ionicons
                  name={!r.label.result ? 'alert-circle-outline' : selected ? 'checkmark-circle' : 'ellipse-outline'}
                  size={16}
                  color={selected ? colors.ink : '#FFFFFF'}
                />
                <Text numberOfLines={1} style={[styles.chipText, selected && { color: colors.ink }]}>
                  {nameOf(r)}
                </Text>
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** The accessible alternative to tapping boxes: the same regions as a list, plus the selected region's details. */
export function RegionPanel({
  regions,
  selectedId,
  onSelect,
}: {
  regions: LiveRegion[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const selected = regions.find((r) => r.trackingId === selectedId) ?? null;
  const others = selected ? regions.filter((r) => r !== selected && r.label.result).map((r) => r.label.result!.color_name) : [];
  const result = selected?.label.result ?? null;
  return (
    <View style={styles.panel}>
      <Text style={type.heading} accessibilityRole="header">
        {regions.length} wilayah warna terdeteksi
      </Text>
      <Text style={type.caption}>Wilayah seragam di kamera, bukan pengenalan objek.</Text>
      <View style={styles.rows}>
        {regions.map((r) => {
        const checked = r.trackingId === selectedId;
        return (
          <Pressable
            key={r.trackingId}
            accessibilityRole="radio"
            accessibilityState={{ checked }}
            accessibilityLabel={`${nameOf(r)}, perkiraan`}
            onPress={() => onSelect(checked ? null : r.trackingId)}
            style={[styles.row, checked && styles.rowSelected]}
          >
            <View style={[styles.swatch, { backgroundColor: r.label.result?.measured_hex ?? colors.border }]} />
            <Text style={[type.caption, type.strong, { color: colors.ink }, styles.rowText]} numberOfLines={1}>
              {nameOf(r)}
            </Text>
            <Ionicons name={checked ? 'radio-button-on' : 'radio-button-off'} size={20} color={colors.ink} />
          </Pressable>
        );
        })}
      </View>
      {selected ? (
        <View style={styles.details} accessibilityLiveRegion="polite">
          <Text style={type.label}>Warna dominan</Text>
          {result ? (
            <Text style={type.caption}>
              {result.color_name} · perkiraan · {result.measured_hex} · kelompok {result.family}
            </Text>
          ) : null}
          {selected.label.state === 'uncertain' ? <QualityBadge level="uncertain" /> : null}
          {selected.label.warning ? <Text style={type.caption}>{selected.label.warning}</Text> : null}
          {others.length ? <Text style={type.caption}>Warna lainnya di layar: {others.join(', ')}</Text> : null}
        </View>
      ) : (
        <Text style={type.caption}>Pilih satu wilayah untuk melihat detailnya.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    position: 'absolute',
    borderWidth: 4,
    borderColor: '#FFFFFF',
    borderRadius: radius.sm,
    // dark halo: visible on both light and dark backgrounds
    boxShadow: '0 0 0 2px rgba(0,0,0,0.7)',
  },
  chipWrap: { position: 'absolute', width: CHIP_WIDTH, alignItems: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    maxWidth: CHIP_WIDTH,
    paddingHorizontal: spacing.ms,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.78)',
  },
  chipSelected: { backgroundColor: colors.primary },
  chipText: { ...type.caption, ...type.strong, color: '#FFFFFF', flexShrink: 1 },
  panel: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  rows: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  // chips, not full-width rows: the camera view must keep most of the screen
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: MIN_TOUCH,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.border,
  },
  rowSelected: { borderColor: colors.ink },
  rowText: { maxWidth: 130 },
  swatch: { width: 20, height: 20, borderRadius: radius.sm, borderWidth: 2, borderColor: colors.ink },
  details: { gap: 2, paddingTop: spacing.xs },
});
