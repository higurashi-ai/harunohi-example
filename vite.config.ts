import { existsSync } from 'node:fs';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  if (mode === 'menu') {
    return {
      root: 'src/menu',
      base: '/menu/',
      publicDir: false,
      build: { outDir: '../../dist/menu', emptyOutDir: true },
    };
  }
  return {
    define: {
      'import.meta.env.VITE_AVATAR_MODEL': JSON.stringify(String(existsSync('public/media/character.clm'))),
      'import.meta.env.VITE_STORY_SOUND': JSON.stringify(String(existsSync('public/media/audio'))),
    },
  };
});
