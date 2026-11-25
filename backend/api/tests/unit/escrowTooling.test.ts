import { describe, it, expect, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  createEscrowContainer,
  writeContainerAtomically,
  assertNoPassphraseInArgvOrEnv,
  buildCanonicalAad,
  wipeBuffer,
  loadHistoricalKeyMaterial,
  APPROVED_HISTORICAL_KEYS,
  FORBIDDEN_ESCROW_KEYS,
  ESCROW_FORMAT_VERSION,
  ESCROW_ALGORITHM,
  SCRYPT_PARAMS,
  MAX_PASSPHRASE_BYTES
} from '../../src/scripts/create_legacy_key_escrow.mjs';
import {
  recoverEscrowPayload,
  validateEscrowContainer,
  decryptEnvelopeWithKey,
  isMainModule,
  ALLOWED_CONTAINER_KEYS,
  ALLOWED_KDF_KEYS,
  ALLOWED_KDF_PARAMS_KEYS
} from '../../src/scripts/recover_legacy_key.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const createScriptPath = path.resolve(__dirname, '../../src/scripts/create_legacy_key_escrow.mjs');
const recoverScriptPath = path.resolve(__dirname, '../../src/scripts/recover_legacy_key.mjs');

describe('Legacy Key Escrow Tooling (AES-256-GCM + Scrypt)', () => {
  // Synthetic test vectors (NEVER use real keys or clinical data in unit tests)
  const syntheticKeyMaterial = crypto.randomBytes(32);
  const syntheticKeyHex = syntheticKeyMaterial.toString('hex');
  const syntheticKeyFingerprint = crypto.createHash('sha256').update(syntheticKeyMaterial).digest('hex');
  const syntheticPassphrase = Buffer.from('synthetic-csprng-test-passphrase-2026-secure!', 'utf8');

  // Synthetic clinical note envelope for vector tests
  const syntheticKid = 'kid_synthetic_test_v1';
  const syntheticNotePlaintext = 'Synthetic clinical note intake test content 2026.';

  function createSyntheticEnvelope(kid: string, keyBuf: Buffer, text: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
    const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `enc:v1:${kid}:${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`;
  }

  it('successfully creates and recovers an escrow container in memory (round-trip)', () => {
    const metadata = {
      purpose: 'Unit Test Synthetic Escrow Round-trip',
      notes: 'Synthetic test vector validation'
    };

    const container = createEscrowContainer({
      targetKeyId: syntheticKid,
      keyMaterialBuffer: syntheticKeyMaterial,
      recoveryPassphraseBuffer: syntheticPassphrase,
      metadata
    });

    // Assert container format compliance
    expect(container).toBeDefined();
    expect(container.format).toBe(ESCROW_FORMAT_VERSION);
    expect(container.target_key_id).toBe(syntheticKid);
    expect(container.algorithm).toBe(ESCROW_ALGORITHM);
    expect(container.kdf.name).toBe('scrypt');
    expect(container.kdf.params.N).toBe(SCRYPT_PARAMS.N);
    expect(container.kdf.params.r).toBe(SCRYPT_PARAMS.r);
    expect(container.kdf.params.p).toBe(SCRYPT_PARAMS.p);
    expect(container.kdf.params.keylen).toBe(32);
    expect(container.kdf.salt_hex).toMatch(/^[0-9a-f]{64}$/i);
    expect(container.iv_hex).toMatch(/^[0-9a-f]{24}$/i);
    expect(container.auth_tag_hex).toMatch(/^[0-9a-f]{32}$/i);
    expect(container.ciphertext_hex.length % 2).toBe(0);

    // Assert recovery round-trip
    const recovered = recoverEscrowPayload({
      container,
      recoveryPassphraseBuffer: syntheticPassphrase
    });

    expect(recovered).toBeDefined();
    expect(recovered.targetKeyId).toBe(syntheticKid);
    expect(recovered.keyFingerprint).toBe(syntheticKeyFingerprint);
    expect(recovered.keyBuffer.toString('hex')).toBe(syntheticKeyHex);
    expect(recovered.payload.purpose).toBe(metadata.purpose);
  });

  it('rejects an incorrect recovery passphrase safely without leaking details', () => {
    const container = createEscrowContainer({
      targetKeyId: syntheticKid,
      keyMaterialBuffer: syntheticKeyMaterial,
      recoveryPassphraseBuffer: syntheticPassphrase
    });

    const incorrectPassphrase = Buffer.from('completely-incorrect-passphrase-random-9999!', 'utf8');

    expect(() => {
      recoverEscrowPayload({
        container,
        recoveryPassphraseBuffer: incorrectPassphrase
      });
    }).toThrow(/Decryption failed: Integrity check or authentication tag mismatch/);
  });

  it('rejects tampered ciphertext with cryptographic authentication failure', () => {
    const container = createEscrowContainer({
      targetKeyId: syntheticKid,
      keyMaterialBuffer: syntheticKeyMaterial,
      recoveryPassphraseBuffer: syntheticPassphrase
    });

    // Tamper with one hex character in ciphertext
    const tamperedHex = container.ciphertext_hex.slice(0, -2) + (container.ciphertext_hex.endsWith('00') ? 'ff' : '00');
    const tamperedContainer = {
      ...container,
      ciphertext_hex: tamperedHex
    };

    expect(() => {
      recoverEscrowPayload({
        container: tamperedContainer,
        recoveryPassphraseBuffer: syntheticPassphrase
      });
    }).toThrow(/Decryption failed: Integrity check or authentication tag mismatch/);
  });

  it('rejects tampered metadata through Authenticated Additional Data (AAD) verification', () => {
    const container = createEscrowContainer({
      targetKeyId: syntheticKid,
      keyMaterialBuffer: syntheticKeyMaterial,
      recoveryPassphraseBuffer: syntheticPassphrase
    });

    // Tamper with target_key_id in metadata header
    const tamperedContainer = {
      ...container,
      target_key_id: 'kid_tampered_attacker_id'
    };

    expect(() => {
      recoverEscrowPayload({
        container: tamperedContainer,
        recoveryPassphraseBuffer: syntheticPassphrase
      });
    }).toThrow(/Decryption failed: Integrity check or authentication tag mismatch/);
  });

  it('rejects altered KDF parameters through AAD verification', () => {
    const container = createEscrowContainer({
      targetKeyId: syntheticKid,
      keyMaterialBuffer: syntheticKeyMaterial,
      recoveryPassphraseBuffer: syntheticPassphrase
    });

    // Tamper with salt or parameters in KDF block
    const tamperedContainer = {
      ...container,
      kdf: {
        ...container.kdf,
        salt_hex: '00'.repeat(32) // Altered salt
      }
    };

    expect(() => {
      recoverEscrowPayload({
        container: tamperedContainer,
        recoveryPassphraseBuffer: syntheticPassphrase
      });
    }).toThrow(/Decryption failed: Integrity check or authentication tag mismatch/);
  });

  it('strictly validates container schema and rejects invalid version or format', () => {
    const container = createEscrowContainer({
      targetKeyId: syntheticKid,
      keyMaterialBuffer: syntheticKeyMaterial,
      recoveryPassphraseBuffer: syntheticPassphrase
    });

    // 1. Invalid format version
    expect(() => {
      validateEscrowContainer({ ...container, format: 'savelix-crypto-escrow-v99' });
    }).toThrow(/Unsupported container format/);

    // 2. Unsupported cipher algorithm
    expect(() => {
      validateEscrowContainer({ ...container, algorithm: 'aes-128-cbc' });
    }).toThrow(/Unsupported cipher algorithm/);

    // 3. Missing target_key_id
    expect(() => {
      validateEscrowContainer({ ...container, target_key_id: '' });
    }).toThrow(/target_key_id must be a non-empty string/);

    // 4. Non-object container
    expect(() => {
      validateEscrowContainer(null);
    }).toThrow(/Malformed container/);
  });

  it('strictly rejects invalid salt, nonce, and authentication tag lengths prior to decryption', () => {
    const container = createEscrowContainer({
      targetKeyId: syntheticKid,
      keyMaterialBuffer: syntheticKeyMaterial,
      recoveryPassphraseBuffer: syntheticPassphrase
    });

    // Invalid salt length (16 bytes instead of 32)
    expect(() => {
      validateEscrowContainer({
        ...container,
        kdf: { ...container.kdf, salt_hex: 'abcd'.repeat(8) }
      });
    }).toThrow(/salt_hex must be exactly 64 hex characters/);

    // Invalid IV length (16 bytes instead of 12)
    expect(() => {
      validateEscrowContainer({
        ...container,
        iv_hex: '00'.repeat(16)
      });
    }).toThrow(/iv_hex must be exactly 24 hex characters/);

    // Invalid Auth Tag length (12 bytes instead of 16)
    expect(() => {
      validateEscrowContainer({
        ...container,
        auth_tag_hex: '00'.repeat(12)
      });
    }).toThrow(/auth_tag_hex must be exactly 32 hex characters/);

    // Odd-length ciphertext hex
    expect(() => {
      validateEscrowContainer({
        ...container,
        ciphertext_hex: 'abc'
      });
    }).toThrow(/ciphertext_hex must be a non-empty, even-length hex string/);

    // Invalid KDF maxmem ceiling (exceeding 64MB)
    expect(() => {
      validateEscrowContainer({
        ...container,
        kdf: {
          ...container.kdf,
          params: { ...container.kdf.params, maxmem: 128 * 1024 * 1024 }
        }
      });
    }).toThrow(/Invalid KDF maxmem/);
  });

  it('strictly rejects unrecognized or injected properties across all container sections (anti-smuggling)', () => {
    const container = createEscrowContainer({
      targetKeyId: syntheticKid,
      keyMaterialBuffer: syntheticKeyMaterial,
      recoveryPassphraseBuffer: syntheticPassphrase
    });

    // 1. Extra top-level property
    expect(() => {
      validateEscrowContainer({
        ...container,
        unauthorized_injected_metadata: 'backdoor'
      });
    }).toThrow(/Unrecognized top-level field 'unauthorized_injected_metadata'/);

    // 2. Extra property in kdf block
    expect(() => {
      validateEscrowContainer({
        ...container,
        kdf: {
          ...container.kdf,
          unauthorized_kdf_field: 'exploit'
        }
      });
    }).toThrow(/Unrecognized field 'unauthorized_kdf_field' in kdf specification/);

    // 3. Extra parameter in kdf.params block
    expect(() => {
      validateEscrowContainer({
        ...container,
        kdf: {
          ...container.kdf,
          params: {
            ...container.kdf.params,
            unauthorized_param: 1234
          }
        }
      });
    }).toThrow(/Unrecognized parameter 'unauthorized_param' in kdf.params/);
  });

  it('decrypts controlled synthetic test envelopes with recovered key', () => {
    const envelope = createSyntheticEnvelope(syntheticKid, syntheticKeyMaterial, syntheticNotePlaintext);
    const expectedPlaintextHash = crypto.createHash('sha256').update(syntheticNotePlaintext).digest('hex');

    const container = createEscrowContainer({
      targetKeyId: syntheticKid,
      keyMaterialBuffer: syntheticKeyMaterial,
      recoveryPassphraseBuffer: syntheticPassphrase
    });

    const recovered = recoverEscrowPayload({
      container,
      recoveryPassphraseBuffer: syntheticPassphrase
    });

    // Use recovered key to decrypt the synthetic envelope
    const decryptedBuf = decryptEnvelopeWithKey(envelope, recovered.keyBuffer);
    const decryptedText = decryptedBuf.toString('utf8');
    const decryptedHash = crypto.createHash('sha256').update(decryptedBuf).digest('hex');

    expect(decryptedText).toBe(syntheticNotePlaintext);
    expect(decryptedHash).toBe(expectedPlaintextHash);

    // Wipe memory buffer
    wipeBuffer(decryptedBuf);
    wipeBuffer(recovered.keyBuffer);
  });

  it('enforces that error messages contain zero key material, plaintexts, or passphrases', () => {
    const secretPassphrase = 'SuperSecretUniquePassphraseString12345!';
    const container = createEscrowContainer({
      targetKeyId: syntheticKid,
      keyMaterialBuffer: syntheticKeyMaterial,
      recoveryPassphraseBuffer: Buffer.from(secretPassphrase, 'utf8')
    });

    try {
      recoverEscrowPayload({
        container,
        recoveryPassphraseBuffer: Buffer.from('wrong-passphrase-does-not-match-2026', 'utf8')
      });
      expect.fail('Expected recovery to throw');
    } catch (err: any) {
      expect(err.message).not.toContain(secretPassphrase);
      expect(err.message).not.toContain(syntheticKeyHex);
      expect(err.message).not.toContain('wrong-passphrase');
    }
  });

  it('guarantees that importing the module does not execute CLI operations', () => {
    // When imported by Vitest, isMainModule must evaluate to false
    const mainCheck = isMainModule(import.meta.url);
    expect(mainCheck).toBe(false);
  });

  describe('Historical Key Ingestion & Fingerprint Validation (loadHistoricalKeyMaterial)', () => {
    // Synthetic approved historical key fixture matching kid_2026_v1 approved fingerprint
    const syntheticApprovedV1Hex = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const syntheticActiveV2Hex = 'ff'.repeat(32);
    const validSyntheticEnv = `
ACTIVE_ENCRYPTION_KEY_ID="kid_2026_v2"
ENCRYPTION_KEY_RING="{\\"kid_2026_v1\\":\\"${syntheticApprovedV1Hex}\\",\\"kid_2026_v2\\":\\"${syntheticActiveV2Hex}\\"}"
`;

    it('successfully extracts explicitly requested historical key kid_2026_v1 and verifies fingerprint', () => {
      const result = loadHistoricalKeyMaterial({
        targetKid: 'kid_2026_v1',
        rawEnvContent: validSyntheticEnv
      });

      expect(result).toBeDefined();
      expect(result.targetKid).toBe('kid_2026_v1');
      expect(result.fingerprint).toBe(APPROVED_HISTORICAL_KEYS['kid_2026_v1'].expectedFingerprint);
      expect(Buffer.isBuffer(result.keyBuffer)).toBe(true);
      expect(result.keyBuffer.length).toBe(32);

      // Clean memory hygiene
      wipeBuffer(result.keyBuffer);
    });

    it('throws immediate error if requested historical key is missing from ENCRYPTION_KEY_RING', () => {
      const missingKeyEnv = `
ACTIVE_ENCRYPTION_KEY_ID="kid_2026_v2"
ENCRYPTION_KEY_RING="{\\"kid_2026_v2\\":\\"${syntheticActiveV2Hex}\\"}"
`;

      expect(() => {
        loadHistoricalKeyMaterial({
          targetKid: 'kid_2026_v1',
          rawEnvContent: missingKeyEnv
        });
      }).toThrow(/Historical key 'kid_2026_v1' not found in ENCRYPTION_KEY_RING/);
    });

    it('throws immediate security violation if duplicate definition of target key exists in raw key ring', () => {
      const duplicateKeyEnv = `
ACTIVE_ENCRYPTION_KEY_ID="kid_2026_v2"
ENCRYPTION_KEY_RING="{\\"kid_2026_v1\\":\\"${syntheticApprovedV1Hex}\\",\\"kid_2026_v1\\":\\"${'00'.repeat(32)}\\",\\"kid_2026_v2\\":\\"${syntheticActiveV2Hex}\\"}"
`;

      expect(() => {
        loadHistoricalKeyMaterial({
          targetKid: 'kid_2026_v1',
          rawEnvContent: duplicateKeyEnv
        });
      }).toThrow(/Duplicate definition of key ID 'kid_2026_v1' detected in ENCRYPTION_KEY_RING/);
    });

    it('explicitly rejects active production key kid_2026_v2 from escrow', () => {
      expect(() => {
        loadHistoricalKeyMaterial({
          targetKid: 'kid_2026_v2',
          rawEnvContent: validSyntheticEnv
        });
      }).toThrow(/Cannot escrow active encryption key 'kid_2026_v2'/);
    });

    it('explicitly rejects any key configured as ACTIVE_ENCRYPTION_KEY_ID', () => {
      const activeV1Env = `
ACTIVE_ENCRYPTION_KEY_ID="kid_2026_v1"
ENCRYPTION_KEY_RING="{\\"kid_2026_v1\\":\\"${syntheticApprovedV1Hex}\\"}"
`;

      expect(() => {
        loadHistoricalKeyMaterial({
          targetKid: 'kid_2026_v1',
          rawEnvContent: activeV1Env
        });
      }).toThrow(/Target key 'kid_2026_v1' is currently configured as the ACTIVE_ENCRYPTION_KEY_ID/);
    });

    it('rejects unapproved key IDs that are not registered historical keys', () => {
      expect(() => {
        loadHistoricalKeyMaterial({
          targetKid: 'kid_unknown_attacker_key',
          rawEnvContent: validSyntheticEnv
        });
      }).toThrow(/Key ID 'kid_unknown_attacker_key' is not an approved historical key/);
    });

    it('throws immediate verification failure if computed key fingerprint does not match approved fingerprint', () => {
      const alteredKeyEnv = `
ACTIVE_ENCRYPTION_KEY_ID="kid_2026_v2"
ENCRYPTION_KEY_RING="{\\"kid_2026_v1\\":\\"${'aa'.repeat(32)}\\",\\"kid_2026_v2\\":\\"${syntheticActiveV2Hex}\\"}"
`;

      expect(() => {
        loadHistoricalKeyMaterial({
          targetKid: 'kid_2026_v1',
          rawEnvContent: alteredKeyEnv
        });
      }).toThrow(/Key integrity verification failed: Fingerprint for 'kid_2026_v1' does not match the approved historical fingerprint/);
    });

    it('guarantees error messages contain zero raw key material or secret hex', () => {
      const secretKeyHex = 'bb'.repeat(32);
      const testEnv = `
ACTIVE_ENCRYPTION_KEY_ID="kid_2026_v2"
ENCRYPTION_KEY_RING="{\\"kid_2026_v1\\":\\"${secretKeyHex}\\",\\"kid_2026_v2\\":\\"${syntheticActiveV2Hex}\\"}"
`;

      try {
        loadHistoricalKeyMaterial({
          targetKid: 'kid_2026_v1',
          rawEnvContent: testEnv
        });
        expect.fail('Expected fingerprint mismatch error');
      } catch (err: any) {
        expect(err.message).not.toContain(secretKeyHex);
        expect(err.message).not.toContain(syntheticActiveV2Hex);
      }
    });
  });

  describe('Passphrase & Key Argument Security Guards (In-Process)', () => {
    const originalArgv = [...process.argv];
    const originalEnv = { ...process.env };

    afterEach(() => {
      process.argv = [...originalArgv];
      process.env = { ...originalEnv };
    });

    it('throws immediate security violation if passphrase passed via CLI flags', () => {
      process.argv.push('--passphrase=forbidden-secret');
      expect(() => assertNoPassphraseInArgvOrEnv()).toThrow(/Passphrase must not be passed via command-line arguments/);
    });

    it('throws immediate security violation if short flag -p passed via CLI', () => {
      process.argv.push('-p');
      process.argv.push('forbidden-secret');
      expect(() => assertNoPassphraseInArgvOrEnv()).toThrow(/Passphrase must not be passed via command-line arguments/);
    });

    it('throws immediate security violation if key passed via --key-hex CLI flag', () => {
      process.argv.push('--key-hex=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
      expect(() => assertNoPassphraseInArgvOrEnv()).toThrow(/Passing raw key material via CLI arguments is strictly prohibited/);
    });

    it('throws immediate security violation if key passed via short -k flag', () => {
      process.argv.push('-k');
      process.argv.push('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
      expect(() => assertNoPassphraseInArgvOrEnv()).toThrow(/Passing raw key material via CLI arguments is strictly prohibited/);
    });

    it('throws immediate security violation if passphrase found in environment variables', () => {
      process.env.ESCROW_RECOVERY_PASSPHRASE = 'leaked-in-environment';
      expect(() => assertNoPassphraseInArgvOrEnv()).toThrow(/Passphrase must not be passed via environment variables/);
    });

    it('throws immediate security violation if key found in environment variables', () => {
      process.env.ESCROW_KEY_HEX = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      expect(() => assertNoPassphraseInArgvOrEnv()).toThrow(/Passing raw key material via environment variables is strictly prohibited/);
    });
  });

  describe('Observable CLI Child Process Rejection (Black-Box Verification)', () => {
    it('generator CLI rejects --passphrase with exit code 1 and security violation message on stderr', () => {
      const res = spawnSync(process.execPath, [createScriptPath, '--passphrase=my-forbidden-secret'], {
        encoding: 'utf8',
        timeout: 5000
      });

      expect(res.status).toBe(1);
      expect(res.stderr).toContain('FATAL ERROR: SECURITY VIOLATION: Passphrase must not be passed via command-line arguments.');
      expect(res.stderr).not.toContain('my-forbidden-secret');
      expect(res.stdout).not.toContain('my-forbidden-secret');
    });

    it('generator CLI rejects short -p flag with exit code 1 and security violation message on stderr', () => {
      const res = spawnSync(process.execPath, [createScriptPath, '-p', 'my-forbidden-secret'], {
        encoding: 'utf8',
        timeout: 5000
      });

      expect(res.status).toBe(1);
      expect(res.stderr).toContain('FATAL ERROR: SECURITY VIOLATION: Passphrase must not be passed via command-line arguments.');
      expect(res.stderr).not.toContain('my-forbidden-secret');
    });

    it('generator CLI rejects --key-hex flag with exit code 1 and security violation message on stderr', () => {
      const res = spawnSync(process.execPath, [createScriptPath, '--key-hex', '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'], {
        encoding: 'utf8',
        timeout: 5000
      });

      expect(res.status).toBe(1);
      expect(res.stderr).toContain('FATAL ERROR: SECURITY VIOLATION: Passing raw key material via CLI arguments is strictly prohibited.');
      expect(res.stderr).not.toContain('0123456789abcdef');
    });

    it('recovery CLI rejects --passphrase with exit code 1 and security violation message on stderr', () => {
      const res = spawnSync(process.execPath, [recoverScriptPath, '--passphrase=my-forbidden-secret'], {
        encoding: 'utf8',
        timeout: 5000
      });

      expect(res.status).toBe(1);
      expect(res.stderr).toContain('[VERIFICATION FAILED] SECURITY VIOLATION: Passphrase must not be passed via command-line arguments.');
      expect(res.stderr).not.toContain('my-forbidden-secret');
    });

    it('generator CLI displays help message with exit code 0 when invoked with --help', () => {
      const res = spawnSync(process.execPath, [createScriptPath, '--help'], {
        encoding: 'utf8',
        timeout: 5000
      });

      expect(res.status).toBe(0);
      expect(res.stdout).toContain('SAVELIX CRM — Legacy Key Escrow Tooling (Generator)');
      expect(res.stdout).toContain('Usage:');
      expect(res.stdout).toContain('--out <path>');
      expect(res.stdout).not.toContain('--key-hex');
    });

    it('recovery CLI displays help message with exit code 0 when invoked with --help', () => {
      const res = spawnSync(process.execPath, [recoverScriptPath, '--help'], {
        encoding: 'utf8',
        timeout: 5000
      });

      expect(res.status).toBe(0);
      expect(res.stdout).toContain('SAVELIX CRM — Legacy Key Escrow Tooling (Recovery & Verification)');
      expect(res.stdout).toContain('Usage:');
      expect(res.stdout).toContain('--container <path>');
    });

    it('generator CLI rejects piped input exceeding MAX_PASSPHRASE_BYTES with exit code 1', () => {
      const tempEnvPath = path.join(os.tmpdir(), `test-env-${Date.now()}.env`);
      const syntheticEnvContent = `
ACTIVE_ENCRYPTION_KEY_ID="kid_2026_v2"
ENCRYPTION_KEY_RING="{\\"kid_2026_v1\\":\\"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef\\",\\"kid_2026_v2\\":\\"${'ff'.repeat(32)}\\"}"
`;
      fs.writeFileSync(tempEnvPath, syntheticEnvContent, 'utf8');

      const oversizedInput = 'A'.repeat(MAX_PASSPHRASE_BYTES + 200);
      const res = spawnSync(process.execPath, [createScriptPath, '--out', 'dummy.json', '--env', tempEnvPath], {
        input: oversizedInput,
        encoding: 'utf8',
        timeout: 5000
      });

      try { fs.unlinkSync(tempEnvPath); } catch {}

      expect(res.status).toBe(1);
      expect(res.stderr).toContain('SECURITY VIOLATION: Piped passphrase input exceeds maximum allowed length of 4096 bytes.');
    });

    it('recovery CLI rejects piped input exceeding MAX_PASSPHRASE_BYTES with exit code 1', () => {
      const dummyContainerPath = path.join(os.tmpdir(), `dummy-${Date.now()}.json`);
      fs.writeFileSync(dummyContainerPath, JSON.stringify({
        format: ESCROW_FORMAT_VERSION,
        target_key_id: 'dummy',
        algorithm: ESCROW_ALGORITHM,
        kdf: { name: 'scrypt', params: { N: 16384, r: 8, p: 1, maxmem: 67108864, keylen: 32 }, salt_hex: '00'.repeat(32) },
        iv_hex: '00'.repeat(12),
        auth_tag_hex: '00'.repeat(16),
        ciphertext_hex: '0000'
      }));

      const oversizedInput = 'B'.repeat(MAX_PASSPHRASE_BYTES + 200);
      const res = spawnSync(process.execPath, [recoverScriptPath, '--container', dummyContainerPath], {
        input: oversizedInput,
        encoding: 'utf8',
        timeout: 5000
      });

      try { fs.unlinkSync(dummyContainerPath); } catch {}

      expect(res.status).toBe(1);
      expect(res.stderr).toContain('SECURITY VIOLATION: Piped passphrase input exceeds maximum allowed length of 4096 bytes.');
    });
  });

  describe('File System Operations & Overwrite Protection', () => {
    const tempDir = path.join(os.tmpdir(), `savelix-escrow-test-${crypto.randomBytes(4).toString('hex')}`);

    afterEach(() => {
      try {
        if (fs.existsSync(tempDir)) {
          fs.rmSync(tempDir, { recursive: true, force: true });
        }
      } catch {
        // ignore
      }
    });

    it('safely creates container atomically and prevents overwriting existing files unless --force is used', () => {
      fs.mkdirSync(tempDir, { recursive: true });
      const targetPath = path.join(tempDir, 'escrow_test.enc.json');

      const container = createEscrowContainer({
        targetKeyId: syntheticKid,
        keyMaterialBuffer: syntheticKeyMaterial,
        recoveryPassphraseBuffer: syntheticPassphrase
      });

      // 1. Initial write succeeds
      writeContainerAtomically(targetPath, container);
      expect(fs.existsSync(targetPath)).toBe(true);

      const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
      expect(parsed.format).toBe(ESCROW_FORMAT_VERSION);

      // 2. Secondary write without force throws error
      expect(() => {
        writeContainerAtomically(targetPath, container, { force: false });
      }).toThrow(/File already exists/);

      // 3. Write with force succeeds
      expect(() => {
        writeContainerAtomically(targetPath, container, { force: true });
      }).not.toThrow();
    });
  });

  describe('Memory Hygiene', () => {
    it('wipes Buffer contents completely using wipeBuffer', () => {
      const secretBuf = Buffer.from('ExtremelySensitiveKeyMaterialBytes1234', 'utf8');
      expect(secretBuf.every(b => b === 0)).toBe(false);

      wipeBuffer(secretBuf);
      expect(secretBuf.every(b => b === 0)).toBe(true);
    });
  });
});
