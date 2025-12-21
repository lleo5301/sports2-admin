/**
 * Jest Configuration for Admin Dashboard
 */

module.exports = {
  // Test environment
  testEnvironment: 'node',

  // Root directory for tests
  rootDir: '.',

  // Test file patterns
  testMatch: [
    '**/tests/**/*.test.js',
    '**/__tests__/**/*.js'
  ],

  // Files to ignore
  testPathIgnorePatterns: [
    '/node_modules/'
  ],

  // Coverage configuration
  collectCoverageFrom: [
    'src/**/*.js',
    '!src/server.js',
    '!src/migrations/**',
    '!src/seeders/**',
    '!src/config/**'
  ],

  // Coverage thresholds
  coverageThreshold: {
    global: {
      branches: 50,
      functions: 50,
      lines: 50,
      statements: 50
    }
  },

  // Coverage directory
  coverageDirectory: 'coverage',

  // Test timeout (default 5 seconds, but e2e tests may need more)
  testTimeout: 30000,

  // Setup files
  setupFilesAfterEnv: [],

  // Verbose output
  verbose: true,

  // Force exit after tests complete
  forceExit: true,

  // Detect open handles (useful for debugging hanging tests)
  detectOpenHandles: true,

  // Module name mapper for path aliases if needed
  moduleNameMapper: {},

  // Transform settings (if using Babel or other transformers)
  transform: {},

  // Clear mocks between tests
  clearMocks: true,

  // Restore mocks after each test
  restoreMocks: true
};
