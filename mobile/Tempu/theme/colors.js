import { resolveScheme } from './themeStore';

// Warm charcoal + Tempu orange. Cream page, white cards, warm charcoal text.
// Orange is kept for the one thing to tap (main buttons, active tab/chip) and
// for money (prices, key numbers). Everything else stays charcoal and calm.
// Semantic colours (danger/warn/success) are kept.
const lightColors = {
  primary: '#F26522',       // Tempu orange - main buttons / CTAs / prices / active
  primaryDark: '#D9541A',   // pressed states
  primarySoft: '#FFF1E8',   // selected chips, highlight cards, icon bubbles

  bg: '#FBF8F4',            // cream page background
  background: '#FBF8F4',
  surface: '#FFFFFF',       // cards
  surfaceMuted: '#F4EFE9',  // inputs / muted fills
  surfaceDark: '#1A1714',   // charcoal hero / headers

  text: '#1A1714',          // warm charcoal
  textMuted: '#6B625A',
  textFaint: '#9A9088',

  border: '#ECE5DD',        // hairline borders
  divider: '#F1EBE4',

  danger: '#BA1A1A',
  dangerSoft: '#FFDAD6',
  warn: '#B45309',
  warnSoft: '#FDF0E3',
  success: '#15803D',       // online state, call buttons
  successSoft: '#E8F4EC',
  accent: '#F26522',
  orange: '#F26522',
};

// Dark: charcoal backgrounds, same orange. Off by default (see themeStore).
const darkColors = {
  primary: '#F26522',
  primaryDark: '#D9541A',
  primarySoft: '#3A2618',

  bg: '#121110',
  background: '#121110',
  surface: '#1C1A18',
  surfaceMuted: '#26221F',
  surfaceDark: '#0B0A09',

  text: '#F3ECE1',
  textMuted: '#B3A899',
  textFaint: '#8A8073',

  border: '#332E29',
  divider: '#26221F',

  danger: '#F87171',
  dangerSoft: '#3A1F1F',
  warn: '#FBBF24',
  warnSoft: '#39290F',
  success: '#4ADE80',
  successSoft: '#16301F',
  accent: '#F26522',
  orange: '#F26522',
};

export const themeScheme = resolveScheme(); // 'light' | 'dark', resolved at load
export const isDark = themeScheme === 'dark';
export const palettes = { light: lightColors, dark: darkColors };
export const colors = isDark ? darkColors : lightColors;
