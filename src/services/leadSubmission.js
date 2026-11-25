/**
 * SAVELIX Lead Submission Service — Backwards-Compatible Forwarder
 *
 * PURPOSE:
 * Provides backwards compatibility for integrations, external tooling, and legacy test
 * imports that historically resolved to `src/services/leadSubmission.js`.
 *
 * AUTHORITATIVE SOURCE:
 * The production lead submission client is maintained at:
 * `src/website/services/leadSubmission.js`
 *
 * EXPORTS:
 * Re-exports all normalization functions, enum maps, retry policies, and API submission
 * dispatchers from the authoritative website module.
 */
export * from '../website/services/leadSubmission.js';
export { default } from '../website/services/leadSubmission.js';
