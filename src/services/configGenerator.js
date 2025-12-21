/**
 * Configuration Generator Service
 * Generates tenant-specific .env files and configuration from templates
 */

const templateEngine = require('../utils/templateEngine');
const secretGenerator = require('../utils/secretGenerator');

// Default base ports for tenant services
const DEFAULT_PORTS = {
  backend: 5000,
  frontend: 3000,
  db: 5432
};

// Default domain for tenant services
const DEFAULT_DOMAIN = 'theprogram1814.com';

/**
 * Required fields for generating tenant configuration
 */
const REQUIRED_FIELDS = ['tenant_slug'];

/**
 * Validates tenant configuration input
 * @param {Object} config - Tenant configuration object
 * @returns {Object} Validation result with isValid flag and errors array
 */
function validateConfig(config) {
  const errors = [];

  if (!config || typeof config !== 'object') {
    return { isValid: false, errors: ['Configuration must be an object'] };
  }

  // Check required fields
  for (const field of REQUIRED_FIELDS) {
    if (!config[field]) {
      errors.push(`Missing required field: ${field}`);
    }
  }

  // Validate tenant_slug format (lowercase, alphanumeric, hyphens, underscores)
  if (config.tenant_slug) {
    if (!/^[a-z][a-z0-9_-]*$/.test(config.tenant_slug)) {
      errors.push('tenant_slug must start with a lowercase letter and contain only lowercase letters, numbers, hyphens, and underscores');
    }
    if (config.tenant_slug.length > 50) {
      errors.push('tenant_slug must be 50 characters or less');
    }
  }

  // Validate port numbers if provided
  const portFields = ['backend_port', 'frontend_port', 'db_port'];
  for (const field of portFields) {
    if (config[field] !== undefined) {
      const port = parseInt(config[field], 10);
      if (isNaN(port) || port < 1024 || port > 65535) {
        errors.push(`${field} must be a valid port number between 1024 and 65535`);
      }
    }
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * Normalizes tenant configuration by applying defaults and generating secrets
 * @param {Object} config - Raw tenant configuration
 * @returns {Object} Normalized configuration with all required fields
 */
function normalizeConfig(config) {
  const normalized = { ...config };
  const slug = config.tenant_slug;

  // Generate secrets if not provided
  if (!normalized.db_password) {
    normalized.db_password = secretGenerator.generateDbPassword();
  }
  if (!normalized.jwt_secret) {
    normalized.jwt_secret = secretGenerator.generateJwtSecret();
  }
  if (!normalized.session_secret) {
    normalized.session_secret = secretGenerator.generatePassword(32);
  }

  // Set database defaults
  normalized.db_name = normalized.db_name || `${slug}_db`;
  normalized.db_user = normalized.db_user || `${slug}_user`;
  normalized.db_host = normalized.db_host || `${slug}_postgres`;
  normalized.db_port = normalized.db_port || DEFAULT_PORTS.db;

  // Set tenant identification
  normalized.tenant_id = normalized.tenant_id || slug;
  normalized.tenant_name = normalized.tenant_name || slug;

  // Set ports
  normalized.backend_port = normalized.backend_port || DEFAULT_PORTS.backend;
  normalized.frontend_port = normalized.frontend_port || DEFAULT_PORTS.frontend;

  // Set domain
  normalized.domain = normalized.domain || DEFAULT_DOMAIN;

  // Set URLs
  normalized.frontend_url = normalized.frontend_url ||
    `https://${slug}.${normalized.domain}`;
  normalized.backend_url = normalized.backend_url ||
    `https://api-${slug}.${normalized.domain}`;
  normalized.api_url = normalized.api_url ||
    `${normalized.backend_url}/api`;

  // Set timestamp
  normalized.timestamp = normalized.timestamp || new Date().toISOString();

  // Set environment
  normalized.node_env = normalized.node_env || 'production';

  return normalized;
}

/**
 * Generates a .env file content string for a tenant
 * @param {Object} config - Tenant configuration object
 * @param {Object} options - Generation options
 * @param {boolean} options.includeComments - Whether to include section comments (default: true)
 * @param {boolean} options.generateSecrets - Whether to generate missing secrets (default: true)
 * @returns {string} The generated .env file content
 * @throws {Error} If configuration is invalid
 */
function generateEnvFile(config, options = {}) {
  const { includeComments = true, generateSecrets = true } = options;

  // Validate configuration
  const validation = validateConfig(config);
  if (!validation.isValid) {
    throw new Error(`Invalid configuration: ${validation.errors.join(', ')}`);
  }

  // Normalize configuration
  const normalizedConfig = generateSecrets ? normalizeConfig(config) : config;

  const lines = [];

  if (includeComments) {
    lines.push(`# Tenant Instance: ${normalizedConfig.tenant_name || normalizedConfig.tenant_slug}`);
    lines.push(`# Generated: ${normalizedConfig.timestamp || new Date().toISOString()}`);
    lines.push('');
  }

  // Tenant Identification
  if (includeComments) {
    lines.push('# Tenant Identification');
  }
  lines.push(`TENANT_ID=${normalizedConfig.tenant_id || normalizedConfig.tenant_slug}`);
  lines.push(`TENANT_SLUG=${normalizedConfig.tenant_slug}`);
  lines.push(`TENANT_NAME=${normalizedConfig.tenant_name || normalizedConfig.tenant_slug}`);
  lines.push('');

  // Environment
  if (includeComments) {
    lines.push('# Environment');
  }
  lines.push(`NODE_ENV=${normalizedConfig.node_env || 'production'}`);
  lines.push(`PORT=${normalizedConfig.backend_port || DEFAULT_PORTS.backend}`);
  lines.push('');

  // Ports
  if (includeComments) {
    lines.push('# Ports');
  }
  lines.push(`BACKEND_PORT=${normalizedConfig.backend_port || DEFAULT_PORTS.backend}`);
  lines.push(`FRONTEND_PORT=${normalizedConfig.frontend_port || DEFAULT_PORTS.frontend}`);
  lines.push(`DB_PORT=${normalizedConfig.db_port || DEFAULT_PORTS.db}`);
  lines.push('');

  // Database
  if (includeComments) {
    lines.push('# Database');
  }
  lines.push(`DB_HOST=${normalizedConfig.db_host}`);
  lines.push(`DB_PORT=${normalizedConfig.db_port || DEFAULT_PORTS.db}`);
  lines.push(`DB_NAME=${normalizedConfig.db_name}`);
  lines.push(`DB_USER=${normalizedConfig.db_user}`);
  lines.push(`DB_PASSWORD=${normalizedConfig.db_password}`);
  lines.push('');

  // Application Secrets
  if (includeComments) {
    lines.push('# Application Secrets');
  }
  lines.push(`JWT_SECRET=${normalizedConfig.jwt_secret}`);
  lines.push('JWT_EXPIRES_IN=7d');
  if (normalizedConfig.session_secret) {
    lines.push(`SESSION_SECRET=${normalizedConfig.session_secret}`);
  }
  lines.push('');

  // URLs
  if (includeComments) {
    lines.push('# URLs');
  }
  lines.push(`FRONTEND_URL=${normalizedConfig.frontend_url}`);
  lines.push(`BACKEND_URL=${normalizedConfig.backend_url}`);
  lines.push(`API_URL=${normalizedConfig.api_url}`);
  lines.push(`APP_URL=${normalizedConfig.frontend_url}`);
  lines.push('');

  // CORS Configuration
  if (includeComments) {
    lines.push('# CORS Configuration');
  }
  const corsOrigins = normalizedConfig.cors_origins ||
    `${normalizedConfig.frontend_url},http://localhost:${normalizedConfig.frontend_port}`;
  lines.push(`CORS_ORIGIN=${corsOrigins}`);
  lines.push('');

  // Rate Limiting
  if (includeComments) {
    lines.push('# Rate Limiting');
  }
  lines.push(`RATE_LIMIT_WINDOW_MS=${normalizedConfig.rate_limit_window_ms || 900000}`);
  lines.push(`RATE_LIMIT_MAX_REQUESTS=${normalizedConfig.rate_limit_max_requests || 100}`);
  lines.push('');

  // File Upload
  if (includeComments) {
    lines.push('# File Upload');
  }
  lines.push(`MAX_FILE_SIZE=${normalizedConfig.max_file_size || 5242880}`);
  lines.push(`UPLOAD_PATH=${normalizedConfig.upload_path || './uploads'}`);
  lines.push('');

  // Logging
  if (includeComments) {
    lines.push('# Logging');
  }
  lines.push(`LOG_LEVEL=${normalizedConfig.log_level || 'info'}`);
  lines.push('');

  // Instance Identification (for multi-tenant tracking)
  if (includeComments) {
    lines.push('# Instance Identification');
  }
  lines.push(`COACH_INSTANCE_ID=${normalizedConfig.tenant_slug}`);
  lines.push(`COACH_NAME=${normalizedConfig.tenant_name || normalizedConfig.tenant_slug}`);

  return lines.join('\n');
}

/**
 * Generates .env file content for a specific service type
 * @param {Object} config - Tenant configuration object
 * @param {string} serviceType - Service type ('backend', 'frontend', 'landing')
 * @param {Object} options - Generation options
 * @returns {string} The generated .env file content for the service
 */
function generateServiceEnvFile(config, serviceType, options = {}) {
  const validation = validateConfig(config);
  if (!validation.isValid) {
    throw new Error(`Invalid configuration: ${validation.errors.join(', ')}`);
  }

  const normalizedConfig = normalizeConfig(config);
  const lines = [];
  const { includeComments = true } = options;

  if (includeComments) {
    lines.push(`# ${serviceType.charAt(0).toUpperCase() + serviceType.slice(1)} Service Configuration`);
    lines.push(`# Tenant: ${normalizedConfig.tenant_name || normalizedConfig.tenant_slug}`);
    lines.push(`# Generated: ${new Date().toISOString()}`);
    lines.push('');
  }

  switch (serviceType) {
    case 'backend':
      lines.push(`NODE_ENV=${normalizedConfig.node_env}`);
      lines.push(`PORT=${DEFAULT_PORTS.backend}`);
      lines.push(`TENANT_ID=${normalizedConfig.tenant_id}`);
      lines.push(`TENANT_SLUG=${normalizedConfig.tenant_slug}`);
      lines.push(`DB_HOST=${normalizedConfig.db_host}`);
      lines.push(`DB_PORT=${DEFAULT_PORTS.db}`);
      lines.push(`DB_NAME=${normalizedConfig.db_name}`);
      lines.push(`DB_USER=${normalizedConfig.db_user}`);
      lines.push(`DB_PASSWORD=${normalizedConfig.db_password}`);
      lines.push(`JWT_SECRET=${normalizedConfig.jwt_secret}`);
      lines.push('JWT_EXPIRES_IN=7d');
      lines.push(`CORS_ORIGIN=${normalizedConfig.frontend_url},http://localhost:${normalizedConfig.frontend_port}`);
      lines.push(`FRONTEND_URL=${normalizedConfig.frontend_url}`);
      lines.push(`COACH_INSTANCE_ID=${normalizedConfig.tenant_slug}`);
      break;

    case 'frontend':
      lines.push(`VITE_API_URL=${normalizedConfig.backend_url}/api`);
      lines.push(`VITE_TENANT_ID=${normalizedConfig.tenant_id}`);
      lines.push(`VITE_TENANT_SLUG=${normalizedConfig.tenant_slug}`);
      break;

    case 'landing':
      lines.push(`REACT_APP_API_URL=${normalizedConfig.backend_url}/api`);
      lines.push(`REACT_APP_FRONTEND_URL=${normalizedConfig.frontend_url}`);
      lines.push(`REACT_APP_TENANT_ID=${normalizedConfig.tenant_id}`);
      break;

    default:
      throw new Error(`Unknown service type: ${serviceType}`);
  }

  return lines.join('\n');
}

/**
 * Generates configuration variables object for template rendering
 * @param {Object} config - Tenant configuration object
 * @returns {Object} Variables object suitable for templateEngine.render()
 */
function generateTemplateVariables(config) {
  const validation = validateConfig(config);
  if (!validation.isValid) {
    throw new Error(`Invalid configuration: ${validation.errors.join(', ')}`);
  }

  const normalized = normalizeConfig(config);

  return {
    // Tenant identification
    TENANT_ID: normalized.tenant_id,
    TENANT_SLUG: normalized.tenant_slug,
    TENANT_NAME: normalized.tenant_name,

    // Coach alias (for backwards compatibility with existing templates)
    COACH_ID: normalized.tenant_slug,
    COACH_NAME: normalized.tenant_name,

    // Timestamps
    TIMESTAMP: normalized.timestamp,

    // Database
    DB_HOST: normalized.db_host,
    DB_PORT: normalized.db_port,
    DB_NAME: normalized.db_name,
    DB_USER: normalized.db_user,
    DB_PASSWORD: normalized.db_password,

    // Secrets
    JWT_SECRET: normalized.jwt_secret,
    SESSION_SECRET: normalized.session_secret,

    // Ports
    BACKEND_PORT: normalized.backend_port,
    FRONTEND_PORT: normalized.frontend_port,

    // Domain and URLs
    DOMAIN: normalized.domain,
    COACH_DOMAIN: normalized.domain,
    FRONTEND_URL: normalized.frontend_url,
    BACKEND_URL: normalized.backend_url,
    API_URL: normalized.api_url
  };
}

/**
 * Renders a template file with tenant configuration
 * @param {string} templatePath - Path to the template file
 * @param {Object} config - Tenant configuration object
 * @param {Object} options - Render options (passed to templateEngine)
 * @returns {Promise<string>} The rendered template content
 */
async function renderTemplate(templatePath, config, options = {}) {
  const variables = generateTemplateVariables(config);
  return templateEngine.renderFile(templatePath, variables, options);
}

/**
 * Renders a template file synchronously with tenant configuration
 * @param {string} templatePath - Path to the template file
 * @param {Object} config - Tenant configuration object
 * @param {Object} options - Render options (passed to templateEngine)
 * @returns {string} The rendered template content
 */
function renderTemplateSync(templatePath, config, options = {}) {
  const variables = generateTemplateVariables(config);
  return templateEngine.renderFileSync(templatePath, variables, options);
}

/**
 * Generates all configuration files for a tenant deployment
 * @param {Object} config - Tenant configuration object
 * @returns {Object} Object containing all generated configuration content
 */
function generateAllConfigs(config) {
  const validation = validateConfig(config);
  if (!validation.isValid) {
    throw new Error(`Invalid configuration: ${validation.errors.join(', ')}`);
  }

  const normalized = normalizeConfig(config);

  return {
    envFile: generateEnvFile(config),
    backendEnv: generateServiceEnvFile(config, 'backend'),
    frontendEnv: generateServiceEnvFile(config, 'frontend'),
    landingEnv: generateServiceEnvFile(config, 'landing'),
    templateVariables: generateTemplateVariables(config),
    normalizedConfig: normalized
  };
}

module.exports = {
  generateEnvFile,
  generateServiceEnvFile,
  generateTemplateVariables,
  renderTemplate,
  renderTemplateSync,
  generateAllConfigs,
  validateConfig,
  normalizeConfig,
  REQUIRED_FIELDS,
  DEFAULT_PORTS,
  DEFAULT_DOMAIN
};
