/**
 * Berwarna design system (Phase 1, "Accessible Playful Minimalism").
 * Contrast ratios are WCAG 2.x, measured against `canvas` unless noted.
 */
export const colors = {
  canvas: '#F4F3EF',
  surface: '#FFFFFF',
  ink: '#191919', // 15.8:1
  textSecondary: '#595959', // 6.3:1
  textMuted: '#6B6B6B', // 4.8:1, captions only
  border: '#DADAD5', // decorative divider, never the only cue for a state

  primary: '#F6C344', // ink on primary 10.7:1; never put grey text on it
  primaryPressed: '#E8B435',
  primaryText: '#191919',

  // Decorative accents for illustrations and soft surfaces, never the sole carrier of meaning.
  sage: '#B8C9A3',
  lavender: '#C8B7E6',
  sky: '#A9CEE8',
  peach: '#F1C4A5',

  error: '#A82D35', // 6.1:1, always paired with an icon and text
  success: '#356749', // 5.9:1, always paired with an icon and text
  warningSurface: '#FBE7D8', // ink 14.7:1, error 5.7:1

  camera: '#0E0E0E',
  scrim: 'rgba(0,0,0,0.55)',
} as const;

/** Scale: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64. Screen padding is `lg`. */
export const spacing = {
  xs: 4,
  sm: 8,
  ms: 12,
  md: 16,
  ml: 20,
  lg: 24,
  xl: 32,
  xxl: 40,
  xxxl: 48,
  huge: 64,
} as const;

export const radius = {
  sm: 10,
  md: 16,
  lg: 24,
  xl: 28,
  pill: 999,
} as const;

/**
 * Manrope (display) and Inter (text) are bundled in assets/fonts and linked natively by the
 * expo-font config plugin as font families, so fontWeight picks the face and nothing loads at runtime.
 */
export const fonts = { display: 'Manrope', text: 'Inter' } as const;

const display = (fontSize: number, lineHeight: number, fontWeight: '700' | '800', letterSpacing: number) => ({
  fontFamily: fonts.display,
  fontSize,
  lineHeight,
  fontWeight,
  letterSpacing,
  color: colors.ink,
});

export const type = {
  wordmark: display(30, 36, '800', -1),
  display: display(36, 42, '800', -1),
  hero: display(32, 38, '800', -0.8),
  title: display(28, 34, '700', -0.5),
  section: display(22, 28, '700', -0.3),
  heading: display(18, 24, '700', -0.1),
  body: { fontFamily: fonts.text, fontSize: 16, lineHeight: 24, color: colors.ink },
  bodySecondary: { fontFamily: fonts.text, fontSize: 16, lineHeight: 24, color: colors.textSecondary },
  caption: { fontFamily: fonts.text, fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  label: {
    fontFamily: fonts.text,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600' as const,
    letterSpacing: 0.4,
    color: colors.textSecondary,
  },
  button: { fontFamily: fonts.text, fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  strong: { fontFamily: fonts.text, fontWeight: '600' as const },
} as const;

export const shadow = {
  soft: { boxShadow: '0 10px 30px -8px rgba(25,25,25,0.16)' },
} as const;

export const MIN_TOUCH = 48;
