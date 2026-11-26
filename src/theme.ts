import { createSystem, defaultConfig } from '@chakra-ui/react';

/** Light and dark value for one semantic token. */
const pair = (light: string, dark: string) => ({
  value: { _light: light, _dark: dark },
});

export const system = createSystem(defaultConfig, {
  globalCss: {
    html: { colorScheme: 'light' },
    'html.dark': { colorScheme: 'dark' },
    body: { bg: 'bg.canvas', color: 'fg' },
  },
  theme: {
    tokens: {
      fonts: {
        heading: { value: `var(--font-geist-sans), system-ui, sans-serif` },
        body: { value: `var(--font-geist-sans), system-ui, sans-serif` },
        mono: { value: `var(--font-geist-mono), ui-monospace, monospace` },
      },
    },
    semanticTokens: {
      colors: {
        bg: {
          DEFAULT: pair('#f6f7fb', '#0d1017'),
          canvas: pair('#f6f7fb', '#0d1017'),
          subtle: pair('#eef0f6', '#141822'),
          muted: pair('#e6e9f2', '#1b202c'),
          emphasized: pair('#dadfeb', '#252b3a'),
          panel: pair('#ffffff', '#161b26'),
          column: pair('#eceff6', '#121621'),
          glass: pair('rgba(246, 247, 251, 0.88)', 'rgba(13, 16, 23, 0.86)'),
        },
        fg: {
          DEFAULT: pair('#131722', '#e7eaf2'),
          muted: pair('#596075', '#9aa3b8'),
          subtle: pair('#8a91a5', '#6b7489'),
        },
        border: {
          DEFAULT: pair('#e1e5ee', '#262c3a'),
          muted: pair('#eaedf4', '#1d2230'),
          emphasized: pair('#cdd3e0', '#353d50'),
        },
      },
    },
  },
});
