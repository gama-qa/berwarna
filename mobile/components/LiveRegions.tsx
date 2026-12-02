import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { QualityBadge } from '@/components/QualityBadge';
import { colors, MIN_TOUCH, radius, spacing, type } from '@/constants/theme';
import type { LiveRegion } from '@/services/liveRegions';
import type { GuidanceLevel, PersonalColorGuidance } from '@/services/personalGuidance';
import type { Size } from '@/services/roi';

const CHIP_WIDTH = 168;

/** Regions the user can see: those whose label has been consistent long enough (or is flagged unclear). */
export const visibleRegions = (regions: LiveRegion[]) => regions.filter((r) => r.label.state !== 'unavailable');

const nameOf = (r: LiveRegion) => (r.label.result ? r.label.result.color_name : 'Kurang jelas');

const RING = 40;
const CONNECTOR = 12;
const GUIDANCE_ICON = { reported_difficulty: 'warning', potential_difficulty: 'information-circle-outline', uncertain: 'help-circle-outline', normal: 'ellipse-outline' } as const;

/** The strongest guidance a region takes part in (reported > general profile note > unclear reading). */
function markOf(guidance: PersonalColorGuidance[], regionId: string): GuidanceLevel | null {
  const levels = guidance.filter((g) => g.regionIds.includes(regionId)).map((g) => g.level);
  return (['reported_difficulty', 'potential_difficulty', 'uncertain'] as const).find((l) => levels.includes(l)) ?? null;
}

/**
 * The shared explanation of the current personal guidance: one line per record, never one per region.
 * Wording is fixed by the engine (reported feedback is stated as the user's own; the profile note is qualified).
 */
export function GuidanceNote({ guidance }: { guidance: PersonalColorGuidance[] }) {
  if (!guidance.length) return null;
  return (
    <View style={styles.guidance} accessibilityLiveRegion="polite">
      <Text style={type.label}>Panduan warna personal</Text>
      {guidance.map((g) => (
        <View key={g.id} style={styles.guidanceRow}>
          <Ionicons name={GUIDANCE_ICON[g.level]} size={20} color={colors.ink} />
          <Text style={[type.body, styles.flex]}>{g.message}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * One label per region, placed on a cell of the region itself; the box of the SELECTED region only. A region box is
 * the extent of a group of similar-colored cells, not an object outline: boxes of wrapped-around regions overlap and
 * would read as objects, so unselected regions get a label and no box. State is carried by icon and text
 * (selected = check icon + thick outline, unclear = warning icon).
 *
 * Personal guidance (Phase 3E): a region in a REPORTED difficulty pair gets "!" in its label, a warning icon and a dashed
 * ring on its anchor (a cell of the region) with a short connector to the label; a profile note or an unclear reading only
 * changes the icon. The ring is drawn only for regions that are currently shown, so it never points at a stale place.
 */
export function RegionOverlay({
  regions,
  container,
  selectedId,
  onSelect,
  guidance = [],
}: {
  regions: LiveRegion[];
  container: Size;
  selectedId: string | null;
  onSelect: (id: string) => void;
  guidance?: PersonalColorGuidance[];
}) {
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {regions.map((r) => {
        const selected = r.trackingId === selectedId;
        const left = Math.min(Math.max(r.centroid.x * container.width - CHIP_WIDTH / 2, 4), container.width - CHIP_WIDTH - 4);
        const mark = r.label.result ? markOf(guidance, r.trackingId) : null;
        const ringed = mark === 'reported_difficulty';
        const ax = r.centroid.x * container.width;
        const ay = r.centroid.y * container.height;
        const below = ay + RING / 2 + CONNECTOR + 44 <= container.height;
        const chipTop = ringed ? (below ? ay + RING / 2 + CONNECTOR : ay - RING / 2 - CONNECTOR - 38) : Math.max(ay - 18, 4);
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
            {ringed ? (
              <>
                <View pointerEvents="none" style={[styles.ring, { left: ax - RING / 2, top: ay - RING / 2 }]} />
                <View pointerEvents="none" style={[styles.connector, { left: ax - 1, top: below ? ay + RING / 2 : ay - RING / 2 - CONNECTOR }]} />
              </>
            ) : null}
            <View pointerEvents="box-none" style={[styles.chipWrap, { left, top: chipTop }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${nameOf(r)}, wilayah warna, perkiraan.${ringed ? ' Warna ini ada di pasangan yang kamu tandai sulit dibedakan.' : ''} ${selected ? 'Dipilih.' : 'Ketuk untuk memilih.'}`}
                onPress={() => onSelect(r.trackingId)}
                hitSlop={8}
                style={[styles.chip, selected && styles.chipSelected]}
              >
                <Ionicons
                  name={!r.label.result ? 'alert-circle-outline' : selected ? 'checkmark-circle' : mark ? GUIDANCE_ICON[mark] : 'ellipse-outline'}
                  size={16}
                  color={selected ? colors.ink : '#FFFFFF'}
                />
                <Text numberOfLines={1} style={[styles.chipText, selected && { color: colors.ink }]}>
                  {ringed ? '! ' : ''}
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
  guidance = [],
}: {
  regions: LiveRegion[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  guidance?: PersonalColorGuidance[];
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
      <GuidanceNote guidance={guidance} />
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
  ring: {
    position: 'absolute',
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    borderWidth: 3,
    borderStyle: 'dashed',
    borderColor: '#FFFFFF',
    boxShadow: '0 0 0 2px rgba(0,0,0,0.7)',
  },
  connector: { position: 'absolute', width: 2, height: CONNECTOR, backgroundColor: '#FFFFFF', boxShadow: '0 0 0 1px rgba(0,0,0,0.7)' },
  guidance: { gap: spacing.xs, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.warningSurface },
  guidanceRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  flex: { flex: 1 },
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
