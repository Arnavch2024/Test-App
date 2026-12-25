import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    coverage: {
      include: ['src/server/**', 'src/web/voice.ts'],
      exclude: ['src/server/index.ts'],
      thresholds: { lines: 85, functions: 85, branches: 80 },
    },
  },
});
