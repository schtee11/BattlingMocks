import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The shared team-needs module lives in ../server/src/shared.
  server: { port: 5173, fs: { allow: ['..'] } },
  test: {
    globals: true,
    environment: 'node',
    environmentMatchGlobs: [
      // Use jsdom for component/page smoke tests
      ['src/pages/**/*.test.*', 'jsdom'],
    ],
  },
});
