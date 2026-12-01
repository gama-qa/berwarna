import { Platform } from 'react-native';

export const colors = {
  background: '#F7F7F4',
  surface: '#FFFFFF',
  text: '#171717',
  textSecondary: '#626262', // 5.7:1 on background, passes WCAG AA
  primary: '#171717',
  onPrimary: '#FFFFFF',
  border: '#DADAD5',
  accent: '#DDE8A6', // decorative only, never the sole carrier of meaning
  danger: '#9B1C1C', // 7.5:1 on white
  warningSurface: '#FBF3DC',
  overlay: 'rgba(0,0,0,0.55)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const radius = {
  sm: 8,
  md: 14,
  lg: 20,
  pill: 999,
} as const;

/** Android ships Noto Serif as `serif`; used sparingly for the wordmark and display text. */
export const fonts = {
  display: Platform.select({ android: 'serif', ios: 'Georgia', default: 'serif' }),
  body: undefined,
} as const;

export const type = {
  wordmark: { fontFamily: fonts.display, fontSize: 30, letterSpacing: -0.5, color: colors.text },
  display: { fontFamily: fonts.display, fontSize: 34, lineHeight: 42, color: colors.text },
  title: { fontSize: 24, lineHeight: 32, fontWeight: '700' as const, color: colors.text },
  heading: { fontSize: 18, lineHeight: 26, fontWeight: '600' as const, color: colors.text },
  body: { fontSize: 16, lineHeight: 24, color: colors.text },
  bodySecondary: { fontSize: 16, lineHeight: 24, color: colors.textSecondary },
  caption: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600' as const, letterSpacing: 0.6, color: colors.textSecondary },
} as const;

export const MIN_TOUCH = 48;
