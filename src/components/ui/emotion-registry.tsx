'use client';

import createCache, { type EmotionCache } from '@emotion/cache';
import { CacheProvider } from '@emotion/react';
import { useServerInsertedHTML } from 'next/navigation';
import { useState, type ReactNode } from 'react';

type Registry = {
  cache: EmotionCache;
  flush: () => { name: string; isGlobal: boolean }[];
};

function createRegistry(): Registry {
  const cache = createCache({ key: 'css' });
  cache.compat = true;
  const prevInsert = cache.insert;
  let inserted: { name: string; isGlobal: boolean }[] = [];
  cache.insert = (...args) => {
    const [selector, serialized] = args;
    if (cache.inserted[serialized.name] === undefined) {
      inserted.push({ name: serialized.name, isGlobal: !selector });
    }
    return prevInsert(...args);
  };
  const flush = () => {
    const prev = inserted;
    inserted = [];
    return prev;
  };
  return { cache, flush };
}

export function EmotionRegistry({ children }: { children: ReactNode }) {
  // The cache is created once for this mount and never replaced.
  // oxlint-disable-next-line eslint/no-unused-vars -- setter is required by hook-use-state naming
  const [registry, setRegistry] = useState(createRegistry);
  const { cache, flush } = registry;

  useServerInsertedHTML(() => {
    const names = flush();
    if (names.length === 0) return null;
    let styles = '';
    const dataEmotion: string[] = [];
    const globals: { name: string; style: string }[] = [];
    for (const { name, isGlobal } of names) {
      const style = cache.inserted[name];
      if (typeof style !== 'string') continue;
      if (isGlobal) {
        globals.push({ name, style });
      } else {
        styles += style;
        dataEmotion.push(name);
      }
    }
    return (
      <>
        {globals.map(({ name, style }) => (
          <style key={name} data-emotion={`${cache.key}-global ${name}`} dangerouslySetInnerHTML={{ __html: style }} />
        ))}
        {styles && (
          <style data-emotion={`${cache.key} ${dataEmotion.join(' ')}`} dangerouslySetInnerHTML={{ __html: styles }} />
        )}
      </>
    );
  });

  return <CacheProvider value={cache}>{children}</CacheProvider>;
}
