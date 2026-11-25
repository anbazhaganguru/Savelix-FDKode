import { defineConfig, configDefaults } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 30000,
    fileParallelism: false,
    // Note: 'tests/unit/escrowTooling.test.ts' is intentionally excluded from the active test runner.
    // Its target legacy scripts ('create_legacy_key_escrow.mjs' and 'recover_legacy_key.mjs')
    // were intentionally excluded during platform sanitization (CRIT-03 Phase 2) to prevent historical key exposure.
    exclude: [...configDefaults.exclude, 'tests/unit/escrowTooling.test.ts']
  }
});
