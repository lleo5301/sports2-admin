/**
 * Secret Generator Utility
 * Provides secure generation of passwords and JWT secrets for deployments
 * Mirrors the functionality of generate_password() and generate_jwt_secret() from provision-coach.sh
 */

const crypto = require('crypto');

// Default lengths matching provision-coach.sh
const DEFAULT_PASSWORD_LENGTH = 24;
const DEFAULT_JWT_SECRET_LENGTH = 64;

// Character set for alphanumeric secrets (matching the bash tr -dc 'a-zA-Z0-9' pattern)
const ALPHANUMERIC_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/**
 * Generates a cryptographically secure random string from a given character set
 * @param {number} length - The desired length of the string
 * @param {string} charset - The character set to use
 * @returns {string} A random string of the specified length
 * @throws {Error} If length is not a positive integer or charset is empty
 */
function generateSecureString(length, charset) {
  if (!Number.isInteger(length) || length <= 0) {
    throw new Error('Length must be a positive integer');
  }

  if (typeof charset !== 'string' || charset.length === 0) {
    throw new Error('Charset must be a non-empty string');
  }

  const charsetLength = charset.length;
  let result = '';

  // Generate random bytes and map to charset
  // Use rejection sampling to avoid modulo bias
  const bytesNeeded = length;
  const randomBytes = crypto.randomBytes(bytesNeeded * 2); // Extra bytes to handle rejections

  let byteIndex = 0;
  while (result.length < length) {
    if (byteIndex >= randomBytes.length) {
      // Need more random bytes (rare case)
      const extraBytes = crypto.randomBytes(length - result.length);
      for (let i = 0; i < extraBytes.length && result.length < length; i++) {
        const randomValue = extraBytes[i];
        // Only use values that can be evenly distributed across charset
        if (randomValue < Math.floor(256 / charsetLength) * charsetLength) {
          result += charset[randomValue % charsetLength];
        }
      }
    } else {
      const randomValue = randomBytes[byteIndex++];
      // Only use values that can be evenly distributed across charset
      if (randomValue < Math.floor(256 / charsetLength) * charsetLength) {
        result += charset[randomValue % charsetLength];
      }
    }
  }

  return result;
}

/**
 * Generates a secure password for database and service authentication
 * Equivalent to: openssl rand -base64 32 | tr -dc 'a-zA-Z0-9' | head -c 24
 * @param {number} [length=24] - The desired length of the password
 * @returns {string} A secure alphanumeric password
 * @throws {Error} If length is not a positive integer
 */
function generatePassword(length = DEFAULT_PASSWORD_LENGTH) {
  return generateSecureString(length, ALPHANUMERIC_CHARS);
}

/**
 * Generates a secure JWT secret for token signing
 * Equivalent to: openssl rand -base64 64 | tr -dc 'a-zA-Z0-9' | head -c 64
 * @param {number} [length=64] - The desired length of the JWT secret
 * @returns {string} A secure alphanumeric JWT secret
 * @throws {Error} If length is not a positive integer
 */
function generateJwtSecret(length = DEFAULT_JWT_SECRET_LENGTH) {
  return generateSecureString(length, ALPHANUMERIC_CHARS);
}

/**
 * Generates a secure database password
 * Alias for generatePassword for semantic clarity
 * @param {number} [length=24] - The desired length of the password
 * @returns {string} A secure alphanumeric database password
 */
function generateDbPassword(length = DEFAULT_PASSWORD_LENGTH) {
  return generatePassword(length);
}

/**
 * Generates all secrets needed for a new deployment
 * @returns {Object} Object containing all generated secrets
 */
function generateDeploymentSecrets() {
  return {
    dbPassword: generateDbPassword(),
    jwtSecret: generateJwtSecret(),
    sessionSecret: generateSecureString(32, ALPHANUMERIC_CHARS)
  };
}

/**
 * Validates that a secret meets minimum security requirements
 * @param {string} secret - The secret to validate
 * @param {Object} options - Validation options
 * @param {number} [options.minLength=16] - Minimum required length
 * @param {boolean} [options.requireAlphanumeric=true] - Require alphanumeric characters
 * @returns {Object} Validation result with isValid flag and any errors
 */
function validateSecret(secret, options = {}) {
  const { minLength = 16, requireAlphanumeric = true } = options;
  const errors = [];

  if (typeof secret !== 'string') {
    return { isValid: false, errors: ['Secret must be a string'] };
  }

  if (secret.length < minLength) {
    errors.push(`Secret must be at least ${minLength} characters long`);
  }

  if (requireAlphanumeric) {
    const hasLower = /[a-z]/.test(secret);
    const hasUpper = /[A-Z]/.test(secret);
    const hasDigit = /[0-9]/.test(secret);

    if (!hasLower || !hasUpper || !hasDigit) {
      errors.push('Secret must contain lowercase, uppercase, and numeric characters');
    }
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

module.exports = {
  generatePassword,
  generateJwtSecret,
  generateDbPassword,
  generateDeploymentSecrets,
  generateSecureString,
  validateSecret,
  DEFAULT_PASSWORD_LENGTH,
  DEFAULT_JWT_SECRET_LENGTH,
  ALPHANUMERIC_CHARS
};
