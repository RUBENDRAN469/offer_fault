/**
 * @fileoverview Argon2id password hashing utilities for OfferVault backend.
 * Uses argon2 npm package (argon2id variant) per hackathon security requirements.
 * OWASP recommended parameters: memory=65536 KB, iterations=3, parallelism=4.
 */

'use strict';

let argon2;
try {
  argon2 = require('argon2');
} catch {
  // argon2 not installed — provide stubs for environments without native bindings
  argon2 = null;
}

/**
 * Argon2id configuration per OWASP Password Storage Cheat Sheet (2024).
 * @constant {Object}
 */
const ARGON2_OPTIONS = {
  type: argon2 ? argon2.argon2id : 2,
  memoryCost: 65536,   // 64 MiB
  timeCost: 3,          // 3 iterations
  parallelism: 4,       // 4 threads
  hashLength: 32,       // 32-byte hash output
};

/**
 * Hash a plain-text password using Argon2id.
 * @async
 * @param {string} password - The plain-text password to hash
 * @returns {Promise<string>} The Argon2id hash string (includes salt and params)
 * @throws {Error} If password is empty or hashing fails
 */
async function hashPassword(password) {
  if (!password || typeof password !== 'string') {
    throw new Error('Password must be a non-empty string');
  }
  if (password.length > 128) {
    throw new Error('Password too long');
  }
  if (!argon2) {
    // Fallback when native argon2 bindings are unavailable: memory-hard scrypt
    // (never plain text / base64). Production builds install argon2.
    const crypto = require('crypto');
    const salt = crypto.randomBytes(16);
    const key = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });
    return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
  }
  return argon2.hash(password, ARGON2_OPTIONS);
}

/**
 * Verify a plain-text password against an Argon2id hash.
 * Uses constant-time comparison internally (argon2 library handles this).
 * @async
 * @param {string} hash - The stored Argon2id hash string
 * @param {string} password - The plain-text password to verify
 * @returns {Promise<boolean>} True if the password matches the hash
 */
async function verifyPassword(hash, password) {
  if (!hash || !password) return false;
  if (hash.startsWith('scrypt$')) {
    const crypto = require('crypto');
    const [, saltHex, keyHex] = hash.split('$');
    const expected = Buffer.from(keyHex || '', 'hex');
    if (expected.length !== 32) return false;
    const got = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 32, { N: 16384, r: 8, p: 1 });
    return crypto.timingSafeEqual(got, expected);
  }
  if (!argon2) return false;
  try {
    return await argon2.verify(hash, password, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}

/**
 * Check if a hash needs to be rehashed (parameters upgraded).
 * @param {string} hash - The stored hash string
 * @returns {boolean} True if the hash should be rehashed with current parameters
 */
function needsRehash(hash) {
  if (!hash) return false;
  if (hash.startsWith('scrypt$')) return Boolean(argon2); // upgrade to Argon2id when available
  if (!argon2) return false;
  try {
    return argon2.needsRehash(hash, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}

/**
 * Compute a SHA-256 hex digest of a string.
 * Used for offer letter fingerprinting (server-side complement to Web Crypto API).
 * @param {string} text - Input text to hash
 * @returns {string} Lowercase hex SHA-256 digest
 */
function sha256Hex(text) {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/** True when the native Argon2id implementation is active. */
const usingArgon2 = () => Boolean(argon2);

module.exports = { usingArgon2, ARGON2_OPTIONS, hashPassword, verifyPassword, needsRehash, sha256Hex };
