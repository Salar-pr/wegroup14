import { defineConfig } from 'vitest/config';

/**
 * Vitest runs the backend only - no frontend assets.
 * `css.postcss` is forced empty so Vite does not try to load the React app's
 * Tailwind/PostCSS configuration from the repository root.
 */
export default defineConfig({
  css: { postcss: { plugins: [] } },
  test: {
    environment: 'node',
    globals: false,
    setupFiles: ['./tests/setup.js'],
    include: ['tests/**/*.test.js'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    reporters: 'default',
  },
});
