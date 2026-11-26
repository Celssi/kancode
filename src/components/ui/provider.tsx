'use client';

import { ChakraProvider } from '@chakra-ui/react';
import { system } from '@/theme';
import { EmotionRegistry } from './emotion-registry';
import { ColorModeProvider, type ColorModeProviderProps } from './color-mode';

export function Provider(props: ColorModeProviderProps) {
  return (
    <EmotionRegistry>
      <ChakraProvider value={system}>
        <ColorModeProvider defaultTheme="system" enableSystem {...props} />
      </ChakraProvider>
    </EmotionRegistry>
  );
}
