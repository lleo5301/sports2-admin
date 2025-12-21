/**
 * Health Checker Service
 * Monitors health status of tenant services (backend, frontend, database)
 * Based on patterns from dockerOrchestrator.js and databaseProvisioner.js
 */

const http = require('http');
const https = require('https');
const { Client } = require('pg');
const configGenerator = require('./configGenerator');

// Health check configuration
const DEFAULT_TIMEOUT = 10000; // 10 seconds
const DEFAULT_RETRY_INTERVAL = 2000; // 2 seconds
const MAX_RETRIES = 3;

// Health status constants
const HEALTH_STATUS = {
  HEALTHY: 'healthy',
  DEGRADED: 'degraded',
  UNHEALTHY: 'unhealthy',
  UNKNOWN: 'unknown'
};

// Service types for health checks
const SERVICE_TYPES = {
  BACKEND: 'backend',
  FRONTEND: 'frontend',
  DATABASE: 'database'
};

/**
 * Makes an HTTP/HTTPS request to check service availability
 * @param {string} url - URL to check
 * @param {Object} options - Request options
 * @returns {Promise<Object>} Health check result
 */
function httpHealthCheck(url, options = {}) {
  const { timeout = DEFAULT_TIMEOUT, method = 'GET' } = options;

  return new Promise((resolve) => {
    const startTime = Date.now();
    const parsedUrl = new URL(url);
    const protocol = parsedUrl.protocol === 'https:' ? https : http;

    const requestOptions = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
      path: parsedUrl.pathname + parsedUrl.search,
      method: method,
      timeout: timeout,
      headers: {
        'User-Agent': 'AdminDashboard-HealthChecker/1.0'
      }
    };

    const req = protocol.request(requestOptions, (res) => {
      const responseTime = Date.now() - startTime;
      const isHealthy = res.statusCode >= 200 && res.statusCode < 500;

      // Consume response data to free up memory
      res.on('data', () => {});
      res.on('end', () => {
        resolve({
          success: isHealthy,
          status: isHealthy ? HEALTH_STATUS.HEALTHY : HEALTH_STATUS.UNHEALTHY,
          statusCode: res.statusCode,
          responseTime,
          url,
          checked_at: new Date().toISOString()
        });
      });
    });

    req.on('timeout', () => {
      req.destroy();
      resolve({
        success: false,
        status: HEALTH_STATUS.UNHEALTHY,
        error: 'Request timeout',
        responseTime: timeout,
        url,
        checked_at: new Date().toISOString()
      });
    });

    req.on('error', (error) => {
      const responseTime = Date.now() - startTime;
      resolve({
        success: false,
        status: HEALTH_STATUS.UNHEALTHY,
        error: error.message,
        errorCode: error.code,
        responseTime,
        url,
        checked_at: new Date().toISOString()
      });
    });

    req.end();
  });
}

/**
 * Checks database connectivity and basic health
 * @param {Object} config - Database configuration
 * @param {Object} options - Check options
 * @returns {Promise<Object>} Database health result
 */
async function checkDatabaseHealth(config, options = {}) {
  const { timeout = DEFAULT_TIMEOUT, includeStats = false } = options;
  const startTime = Date.now();

  const client = new Client({
    host: config.db_host || 'localhost',
    port: config.db_port || 5432,
    database: config.db_name,
    user: config.db_user,
    password: config.db_password,
    connectionTimeoutMillis: timeout
  });

  try {
    await client.connect();

    // Basic connectivity test
    const pingResult = await client.query('SELECT 1 as health_check');

    const result = {
      success: true,
      status: HEALTH_STATUS.HEALTHY,
      connected: true,
      responseTime: Date.now() - startTime,
      database: config.db_name,
      host: config.db_host,
      port: config.db_port,
      checked_at: new Date().toISOString()
    };

    // Optionally include statistics
    if (includeStats) {
      try {
        const statsQuery = `
          SELECT
            (SELECT COUNT(*) FROM users WHERE is_active = true) as active_users,
            (SELECT COUNT(*) FROM teams) as total_teams,
            (SELECT COUNT(*) FROM players) as total_players,
            (SELECT MAX(last_login) FROM users) as last_user_activity
        `;
        const statsResult = await client.query(statsQuery);
        result.stats = {
          active_users: parseInt(statsResult.rows[0]?.active_users || 0, 10),
          total_teams: parseInt(statsResult.rows[0]?.total_teams || 0, 10),
          total_players: parseInt(statsResult.rows[0]?.total_players || 0, 10),
          last_user_activity: statsResult.rows[0]?.last_user_activity
        };
      } catch (statsError) {
        // Stats query failed but connection is healthy
        result.stats = null;
        result.statsError = 'Could not retrieve statistics - tables may not exist yet';
      }
    }

    return result;
  } catch (error) {
    return {
      success: false,
      status: HEALTH_STATUS.UNHEALTHY,
      connected: false,
      error: error.message,
      errorCode: error.code,
      responseTime: Date.now() - startTime,
      database: config.db_name,
      host: config.db_host,
      port: config.db_port,
      checked_at: new Date().toISOString()
    };
  } finally {
    try {
      await client.end();
    } catch {
      // Ignore close errors
    }
  }
}

/**
 * Checks backend API health
 * @param {Object} deployment - Deployment configuration
 * @param {Object} options - Check options
 * @returns {Promise<Object>} Backend health result
 */
async function checkBackendHealth(deployment, options = {}) {
  const { timeout = DEFAULT_TIMEOUT } = options;

  // Determine the backend URL from deployment configuration
  let backendUrl;

  if (deployment.configuration?.backend_url) {
    backendUrl = deployment.configuration.backend_url;
  } else if (deployment.subdomain) {
    backendUrl = `https://api-${deployment.subdomain}.theprogram1814.com`;
  } else if (deployment.domain) {
    backendUrl = deployment.domain.startsWith('http')
      ? deployment.domain
      : `https://${deployment.domain}`;
  } else {
    // Fallback to localhost with port from configuration
    const port = deployment.configuration?.ports?.backend || 5000;
    backendUrl = `http://localhost:${port}`;
  }

  // Check the health endpoint
  const healthEndpoint = `${backendUrl}/api/health`;
  const result = await httpHealthCheck(healthEndpoint, { timeout });

  return {
    ...result,
    service: SERVICE_TYPES.BACKEND,
    endpoint: healthEndpoint
  };
}

/**
 * Checks frontend availability
 * @param {Object} deployment - Deployment configuration
 * @param {Object} options - Check options
 * @returns {Promise<Object>} Frontend health result
 */
async function checkFrontendHealth(deployment, options = {}) {
  const { timeout = DEFAULT_TIMEOUT } = options;

  // Determine the frontend URL from deployment configuration
  let frontendUrl;

  if (deployment.configuration?.frontend_url) {
    frontendUrl = deployment.configuration.frontend_url;
  } else if (deployment.subdomain) {
    frontendUrl = `https://${deployment.subdomain}.theprogram1814.com`;
  } else if (deployment.domain) {
    frontendUrl = deployment.domain.startsWith('http')
      ? deployment.domain
      : `https://${deployment.domain}`;
  } else {
    // Fallback to localhost with port from configuration
    const port = deployment.configuration?.ports?.frontend || 3000;
    frontendUrl = `http://localhost:${port}`;
  }

  const result = await httpHealthCheck(frontendUrl, { timeout });

  return {
    ...result,
    service: SERVICE_TYPES.FRONTEND,
    endpoint: frontendUrl
  };
}

/**
 * Performs a comprehensive health check for all tenant services
 * @param {Object} deployment - Deployment record with configuration
 * @param {Object} options - Check options
 * @returns {Promise<Object>} Comprehensive health check result
 */
async function checkTenantHealth(deployment, options = {}) {
  const {
    checkBackend = true,
    checkFrontend = true,
    checkDatabase = true,
    includeStats = true,
    timeout = DEFAULT_TIMEOUT
  } = options;

  const startTime = Date.now();
  const results = {
    deployment_id: deployment.id,
    deployment_name: deployment.name,
    overall_status: HEALTH_STATUS.UNKNOWN,
    services: {},
    checked_at: new Date().toISOString(),
    total_check_time: 0
  };

  // Run health checks in parallel for efficiency
  const checks = [];

  if (checkDatabase) {
    // Build database config from deployment
    const dbConfig = {
      db_host: process.env.TENANT_DB_HOST || '147.182.135.128',
      db_port: deployment.configuration?.ports?.db || 5432,
      db_name: deployment.database_name,
      db_user: process.env.TENANT_DB_USER || 'app_user',
      db_password: process.env.TENANT_DB_PASSWORD
    };
    checks.push(
      checkDatabaseHealth(dbConfig, { timeout, includeStats })
        .then(result => { results.services.database = result; })
    );
  }

  if (checkBackend) {
    checks.push(
      checkBackendHealth(deployment, { timeout })
        .then(result => { results.services.backend = result; })
    );
  }

  if (checkFrontend) {
    checks.push(
      checkFrontendHealth(deployment, { timeout })
        .then(result => { results.services.frontend = result; })
    );
  }

  // Wait for all checks to complete
  await Promise.all(checks);

  // Calculate overall status
  results.overall_status = calculateOverallStatus(results.services);
  results.total_check_time = Date.now() - startTime;

  return results;
}

/**
 * Calculates overall health status from individual service statuses
 * @param {Object} services - Service health results
 * @returns {string} Overall health status
 */
function calculateOverallStatus(services) {
  const statuses = Object.values(services).map(s => s.status);

  if (statuses.length === 0) {
    return HEALTH_STATUS.UNKNOWN;
  }

  // If all services are healthy, overall is healthy
  if (statuses.every(s => s === HEALTH_STATUS.HEALTHY)) {
    return HEALTH_STATUS.HEALTHY;
  }

  // If any service is unhealthy, check database specifically
  // Database down is critical
  if (services.database && services.database.status === HEALTH_STATUS.UNHEALTHY) {
    return HEALTH_STATUS.UNHEALTHY;
  }

  // If database is healthy but other services are down, it's degraded
  const healthyCount = statuses.filter(s => s === HEALTH_STATUS.HEALTHY).length;
  if (healthyCount > 0) {
    return HEALTH_STATUS.DEGRADED;
  }

  // All services are unhealthy
  return HEALTH_STATUS.UNHEALTHY;
}

/**
 * Maps overall health status to legacy status for backwards compatibility
 * @param {string} overallStatus - Overall health status
 * @returns {string} Legacy health status
 */
function mapToLegacyStatus(overallStatus) {
  switch (overallStatus) {
    case HEALTH_STATUS.HEALTHY:
      return 'healthy';
    case HEALTH_STATUS.DEGRADED:
      return 'warning';
    case HEALTH_STATUS.UNHEALTHY:
      return 'critical';
    default:
      return 'unknown';
  }
}

/**
 * Performs health check with retry logic
 * @param {Function} checkFn - Health check function to call
 * @param {Array} args - Arguments to pass to the check function
 * @param {Object} options - Retry options
 * @returns {Promise<Object>} Health check result
 */
async function checkWithRetry(checkFn, args, options = {}) {
  const { maxRetries = MAX_RETRIES, retryInterval = DEFAULT_RETRY_INTERVAL } = options;

  let lastResult = null;
  let attempts = 0;

  while (attempts < maxRetries) {
    lastResult = await checkFn(...args);

    if (lastResult.success) {
      return lastResult;
    }

    attempts++;
    if (attempts < maxRetries) {
      await new Promise(resolve => setTimeout(resolve, retryInterval));
    }
  }

  return {
    ...lastResult,
    retryAttempts: attempts,
    exhaustedRetries: true
  };
}

/**
 * Batch checks health for multiple deployments
 * @param {Array} deployments - Array of deployment records
 * @param {Object} options - Check options
 * @returns {Promise<Array>} Array of health check results
 */
async function checkMultipleTenantsHealth(deployments, options = {}) {
  const { concurrency = 5 } = options;
  const results = [];

  // Process in batches to avoid overwhelming resources
  for (let i = 0; i < deployments.length; i += concurrency) {
    const batch = deployments.slice(i, i + concurrency);
    const batchResults = await Promise.all(
      batch.map(deployment =>
        checkTenantHealth(deployment, options)
          .catch(error => ({
            deployment_id: deployment.id,
            deployment_name: deployment.name,
            overall_status: HEALTH_STATUS.UNKNOWN,
            error: error.message,
            checked_at: new Date().toISOString()
          }))
      )
    );
    results.push(...batchResults);
  }

  return results;
}

/**
 * Creates a health check summary from multiple deployment results
 * @param {Array} results - Array of health check results
 * @returns {Object} Health summary
 */
function createHealthSummary(results) {
  const summary = {
    total: results.length,
    healthy: 0,
    degraded: 0,
    unhealthy: 0,
    unknown: 0,
    checked_at: new Date().toISOString()
  };

  for (const result of results) {
    switch (result.overall_status) {
      case HEALTH_STATUS.HEALTHY:
        summary.healthy++;
        break;
      case HEALTH_STATUS.DEGRADED:
        summary.degraded++;
        break;
      case HEALTH_STATUS.UNHEALTHY:
        summary.unhealthy++;
        break;
      default:
        summary.unknown++;
    }
  }

  return summary;
}

module.exports = {
  // Main health check functions
  checkTenantHealth,
  checkDatabaseHealth,
  checkBackendHealth,
  checkFrontendHealth,

  // Utility functions
  httpHealthCheck,
  checkWithRetry,
  calculateOverallStatus,
  mapToLegacyStatus,

  // Batch operations
  checkMultipleTenantsHealth,
  createHealthSummary,

  // Constants
  HEALTH_STATUS,
  SERVICE_TYPES,
  DEFAULT_TIMEOUT,
  DEFAULT_RETRY_INTERVAL,
  MAX_RETRIES
};
