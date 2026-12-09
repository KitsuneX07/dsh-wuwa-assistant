import type { TextKey } from './locales.ts';

const paletteTokens = {
  page: ['--dsw-alias-bg-base'],
  surface: ['--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-layer-3'],
  sidebar: ['--dsw-specific-sidebar-fill', '--dsw-alias-bg-module-platform'],
  text: ['--dsw-alias-label-primary'],
  mutedText: ['--dsw-alias-label-secondary'],
  border: ['--dsw-alias-border-l2'],
  accent: ['--dsw-alias-state-business-primary', '--dsw-focus-ring-color'],
  accentSurface: ['--dsw-alias-state-business-tertiary'],
  action: ['--dsw-alias-button-info-fill'],
  actionHover: ['--dsw-alias-button-info-hover'],
} as const;

export type ThemePalette = Record<keyof typeof paletteTokens, string>;
export type ThemeTokenOverrides = Record<string, { light: string; dark: string }>;

export interface CharacterTheme {
  id: string;
  label: TextKey;
  light: ThemePalette;
  dark: ThemePalette;
  background: string;
}

export function themeOverrides(theme: CharacterTheme): ThemeTokenOverrides {
  const overrides: ThemeTokenOverrides = {};
  for (const role of Object.keys(paletteTokens) as (keyof ThemePalette)[]) {
    for (const token of paletteTokens[role]) {
      overrides[token] = { light: theme.light[role], dark: theme.dark[role] };
    }
  }
  return overrides;
}
