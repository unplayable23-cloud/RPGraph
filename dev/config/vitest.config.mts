import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Reuse Vite's transform pipeline so tests handle `import.meta.glob` and
// transitive `.tsx` imports (e.g. Card.tsx via coreDefinitions.ts) without the
// old SSR-build-then-run trick. `environment: 'node'` — no component/DOM tests.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    // Several suites do real work per case — scrypt at N=65536, image
    // conversion, spawning a verifier process — and tip over the 5 s default
    // once the whole suite runs in parallel. Each already allowed itself ~30 s
    // internally; this makes the runner agree.
    testTimeout: 30_000,
    coverage: { provider: 'v8' },
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'electron/**/*.test.ts', 'shared/**/*.test.ts'],
  },
});
