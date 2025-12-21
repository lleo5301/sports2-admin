/**
 * Database Provisioner Service
 * Handles database initialization and migration for tenant instances
 * Based on patterns from coach-deployments/templates/init-coach.template.sql
 */

const path = require('path');
const fs = require('fs').promises;
const { Client } = require('pg');
const templateEngine = require('../utils/templateEngine');
const configGenerator = require('./configGenerator');

// Default paths
const TEMPLATES_DIR = path.resolve(__dirname, '..', '..', 'deployment-templates');
const DEPLOYMENTS_DIR = path.resolve(__dirname, '..', '..', 'deployments');

// Database connection timeout
const CONNECTION_TIMEOUT = 30000; // 30 seconds
const CONNECTION_RETRY_INTERVAL = 2000; // 2 seconds
const MAX_RETRIES = 15;

/**
 * Waits for the database to be ready to accept connections
 * @param {Object} config - Database configuration
 * @param {number} timeout - Maximum wait time in ms
 * @returns {Promise<boolean>} True if database is ready
 */
async function waitForDatabaseReady(config, timeout = CONNECTION_TIMEOUT) {
  const startTime = Date.now();
  let lastError = null;
  let retries = 0;

  while (Date.now() - startTime < timeout && retries < MAX_RETRIES) {
    try {
      const connected = await testDatabaseConnection(config);
      if (connected) {
        return true;
      }
    } catch (error) {
      lastError = error;
    }

    retries++;
    await new Promise(resolve => setTimeout(resolve, CONNECTION_RETRY_INTERVAL));
  }

  throw new Error(`Database not ready after ${timeout}ms: ${lastError?.message || 'Connection timeout'}`);
}

/**
 * Tests database connection
 * @param {Object} config - Database configuration
 * @returns {Promise<boolean>} True if connection successful
 */
async function testDatabaseConnection(config) {
  const client = new Client({
    host: config.db_host || 'localhost',
    port: config.db_port || 5432,
    database: config.db_name,
    user: config.db_user,
    password: config.db_password,
    connectionTimeoutMillis: 5000
  });

  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch (error) {
    throw error;
  } finally {
    try {
      await client.end();
    } catch {
      // Ignore close errors
    }
  }
}

/**
 * Executes SQL statements against the tenant database
 * @param {Object} config - Database configuration
 * @param {string} sql - SQL statements to execute
 * @returns {Promise<Object>} Execution result
 */
async function executeSql(config, sql) {
  const client = new Client({
    host: config.db_host || 'localhost',
    port: config.db_port || 5432,
    database: config.db_name,
    user: config.db_user,
    password: config.db_password,
    connectionTimeoutMillis: 10000
  });

  try {
    await client.connect();
    const result = await client.query(sql);
    return {
      success: true,
      rowCount: result.rowCount,
      command: result.command
    };
  } catch (error) {
    throw new Error(`SQL execution failed: ${error.message}`);
  } finally {
    try {
      await client.end();
    } catch {
      // Ignore close errors
    }
  }
}

/**
 * Generates the init SQL content from template
 * @param {Object} config - Tenant configuration
 * @returns {Promise<string>} Rendered SQL content
 */
async function generateInitSql(config) {
  const templatePath = path.join(TEMPLATES_DIR, 'init-tenant.sql.template');
  const templateVars = configGenerator.generateTemplateVariables(config);

  try {
    const sqlContent = await templateEngine.renderFile(templatePath, templateVars);
    return sqlContent;
  } catch (error) {
    if (error.message.includes('not found')) {
      // Use fallback minimal init SQL if template doesn't exist
      return generateFallbackInitSql(templateVars);
    }
    throw error;
  }
}

/**
 * Generates fallback init SQL when template is not available
 * @param {Object} vars - Template variables
 * @returns {string} Minimal init SQL
 */
function generateFallbackInitSql(vars) {
  return `
-- Tenant Instance Database Initialization
-- Tenant: ${vars.TENANT_NAME || vars.TENANT_SLUG}
-- Instance ID: ${vars.TENANT_ID || vars.TENANT_SLUG}
-- Generated: ${vars.TIMESTAMP || new Date().toISOString()}

-- Create extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Note: The Sequelize migrations will create all tables.
-- This file sets up initial extensions and configurations.
`;
}

/**
 * Runs the init SQL script for a tenant database
 * @param {Object} config - Tenant configuration
 * @returns {Promise<Object>} Execution result
 */
async function runInitSql(config) {
  // Normalize configuration
  const normalizedConfig = configGenerator.normalizeConfig(config);

  // Generate init SQL from template
  const initSql = await generateInitSql(normalizedConfig);

  // Execute the SQL
  const result = await executeSql(normalizedConfig, initSql);

  // Save the generated SQL to deployment directory for reference
  const deploymentDir = path.join(DEPLOYMENTS_DIR, normalizedConfig.tenant_slug);
  try {
    await fs.mkdir(deploymentDir, { recursive: true });
    const initSqlPath = path.join(deploymentDir, 'init-tenant.sql');
    await fs.writeFile(initSqlPath, initSql);
  } catch {
    // Non-critical error, continue
  }

  return {
    ...result,
    sqlGenerated: true,
    sqlLength: initSql.length
  };
}

/**
 * Creates the database extensions required for the application
 * @param {Object} config - Database configuration
 * @returns {Promise<Object>} Result of extension creation
 */
async function createExtensions(config) {
  const extensionsSql = `
    CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
    CREATE EXTENSION IF NOT EXISTS "pg_trgm";
  `;

  try {
    const result = await executeSql(config, extensionsSql);
    return {
      success: true,
      extensions: ['uuid-ossp', 'pg_trgm'],
      ...result
    };
  } catch (error) {
    // pg_trgm might not be available, try with just uuid-ossp
    const fallbackSql = 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp";';
    const fallbackResult = await executeSql(config, fallbackSql);
    return {
      success: true,
      extensions: ['uuid-ossp'],
      warning: 'pg_trgm extension not available',
      ...fallbackResult
    };
  }
}

/**
 * Verifies the database schema is properly set up
 * @param {Object} config - Database configuration
 * @returns {Promise<Object>} Verification result
 */
async function verifyDatabaseSchema(config) {
  const client = new Client({
    host: config.db_host || 'localhost',
    port: config.db_port || 5432,
    database: config.db_name,
    user: config.db_user,
    password: config.db_password,
    connectionTimeoutMillis: 10000
  });

  try {
    await client.connect();

    // Check for essential tables
    const tablesQuery = `
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name;
    `;
    const tablesResult = await client.query(tablesQuery);
    const tables = tablesResult.rows.map(row => row.table_name);

    // Check for extensions
    const extensionsQuery = `
      SELECT extname
      FROM pg_extension
      WHERE extname IN ('uuid-ossp', 'pg_trgm');
    `;
    const extensionsResult = await client.query(extensionsQuery);
    const extensions = extensionsResult.rows.map(row => row.extname);

    return {
      success: true,
      tables,
      extensions,
      tableCount: tables.length,
      hasUuidExtension: extensions.includes('uuid-ossp')
    };
  } catch (error) {
    throw new Error(`Schema verification failed: ${error.message}`);
  } finally {
    try {
      await client.end();
    } catch {
      // Ignore close errors
    }
  }
}

/**
 * Gets database statistics and information
 * @param {Object} config - Database configuration
 * @returns {Promise<Object>} Database statistics
 */
async function getDatabaseStats(config) {
  const client = new Client({
    host: config.db_host || 'localhost',
    port: config.db_port || 5432,
    database: config.db_name,
    user: config.db_user,
    password: config.db_password,
    connectionTimeoutMillis: 10000
  });

  try {
    await client.connect();

    // Get database size
    const sizeQuery = `SELECT pg_database_size($1) as size;`;
    const sizeResult = await client.query(sizeQuery, [config.db_name]);
    const size = sizeResult.rows[0]?.size || 0;

    // Get connection count
    const connectionsQuery = `
      SELECT count(*) as connections
      FROM pg_stat_activity
      WHERE datname = $1;
    `;
    const connectionsResult = await client.query(connectionsQuery, [config.db_name]);
    const connections = parseInt(connectionsResult.rows[0]?.connections || 0, 10);

    // Get table count
    const tableCountQuery = `
      SELECT count(*) as count
      FROM information_schema.tables
      WHERE table_schema = 'public';
    `;
    const tableCountResult = await client.query(tableCountQuery);
    const tableCount = parseInt(tableCountResult.rows[0]?.count || 0, 10);

    return {
      success: true,
      database: config.db_name,
      size,
      sizeHuman: formatBytes(size),
      connections,
      tableCount
    };
  } catch (error) {
    throw new Error(`Failed to get database stats: ${error.message}`);
  } finally {
    try {
      await client.end();
    } catch {
      // Ignore close errors
    }
  }
}

/**
 * Formats bytes to human-readable string
 * @param {number} bytes - Bytes to format
 * @returns {string} Formatted string
 */
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

/**
 * Initializes a tenant database with extensions and initial data
 * Main entry point for database provisioning
 * @param {Object} config - Tenant configuration
 * @param {Object} options - Initialization options
 * @returns {Promise<Object>} Initialization result
 */
async function initializeTenantDatabase(config, options = {}) {
  const {
    waitForReady = true,
    runInit = true,
    timeout = CONNECTION_TIMEOUT
  } = options;

  // Normalize configuration
  const normalizedConfig = configGenerator.normalizeConfig(config);

  const result = {
    tenantSlug: normalizedConfig.tenant_slug,
    database: normalizedConfig.db_name,
    host: normalizedConfig.db_host,
    port: normalizedConfig.db_port,
    steps: [],
    success: false
  };

  try {
    // Step 1: Wait for database to be ready
    if (waitForReady) {
      result.steps.push({ step: 'wait_for_ready', status: 'in_progress' });
      await waitForDatabaseReady(normalizedConfig, timeout);
      result.steps[result.steps.length - 1].status = 'completed';
    }

    // Step 2: Create extensions
    result.steps.push({ step: 'create_extensions', status: 'in_progress' });
    const extensionsResult = await createExtensions(normalizedConfig);
    result.steps[result.steps.length - 1] = {
      step: 'create_extensions',
      status: 'completed',
      extensions: extensionsResult.extensions
    };

    // Step 3: Run init SQL if requested
    if (runInit) {
      result.steps.push({ step: 'run_init_sql', status: 'in_progress' });
      const initResult = await runInitSql(normalizedConfig);
      result.steps[result.steps.length - 1] = {
        step: 'run_init_sql',
        status: 'completed',
        sqlLength: initResult.sqlLength
      };
    }

    // Step 4: Verify schema
    result.steps.push({ step: 'verify_schema', status: 'in_progress' });
    const schemaResult = await verifyDatabaseSchema(normalizedConfig);
    result.steps[result.steps.length - 1] = {
      step: 'verify_schema',
      status: 'completed',
      tableCount: schemaResult.tableCount,
      hasUuidExtension: schemaResult.hasUuidExtension
    };

    result.success = true;
    result.message = 'Database initialized successfully';

    return result;
  } catch (error) {
    // Mark the last step as failed
    if (result.steps.length > 0) {
      const lastStep = result.steps[result.steps.length - 1];
      if (lastStep.status === 'in_progress') {
        lastStep.status = 'failed';
        lastStep.error = error.message;
      }
    }

    result.success = false;
    result.error = error.message;

    throw error;
  }
}

/**
 * Drops a tenant database (for cleanup/destroy operations)
 * WARNING: This is destructive and cannot be undone
 * @param {Object} config - Database configuration
 * @param {Object} adminConfig - Admin database configuration for dropping
 * @returns {Promise<Object>} Drop result
 */
async function dropTenantDatabase(config, adminConfig) {
  const client = new Client({
    host: adminConfig.host || config.db_host || 'localhost',
    port: adminConfig.port || config.db_port || 5432,
    database: 'postgres', // Connect to default postgres database
    user: adminConfig.user || config.db_user,
    password: adminConfig.password || config.db_password,
    connectionTimeoutMillis: 10000
  });

  try {
    await client.connect();

    // Terminate existing connections to the database
    const terminateQuery = `
      SELECT pg_terminate_backend(pid)
      FROM pg_stat_activity
      WHERE datname = $1 AND pid <> pg_backend_pid();
    `;
    await client.query(terminateQuery, [config.db_name]);

    // Drop the database
    // Note: Using string interpolation here since database names can't be parameterized
    const dbName = config.db_name.replace(/[^a-zA-Z0-9_]/g, ''); // Sanitize
    const dropQuery = `DROP DATABASE IF EXISTS "${dbName}";`;
    await client.query(dropQuery);

    return {
      success: true,
      database: config.db_name,
      message: 'Database dropped successfully'
    };
  } catch (error) {
    throw new Error(`Failed to drop database: ${error.message}`);
  } finally {
    try {
      await client.end();
    } catch {
      // Ignore close errors
    }
  }
}

/**
 * Creates a backup of the tenant database
 * @param {Object} config - Database configuration
 * @param {string} backupPath - Path to save the backup
 * @returns {Promise<Object>} Backup result
 */
async function backupTenantDatabase(config, backupPath) {
  // This would typically use pg_dump via exec
  // For now, return a placeholder indicating the feature
  return {
    success: false,
    message: 'Database backup requires pg_dump utility. Use Docker exec to run pg_dump in the container.',
    command: `docker exec ${config.tenant_slug}_postgres pg_dump -U ${config.db_user} ${config.db_name} > ${backupPath}`
  };
}

/**
 * Checks if a database exists
 * @param {Object} config - Database configuration
 * @param {Object} adminConfig - Admin connection configuration
 * @returns {Promise<boolean>} True if database exists
 */
async function databaseExists(config, adminConfig = {}) {
  const client = new Client({
    host: adminConfig.host || config.db_host || 'localhost',
    port: adminConfig.port || config.db_port || 5432,
    database: 'postgres',
    user: adminConfig.user || config.db_user,
    password: adminConfig.password || config.db_password,
    connectionTimeoutMillis: 10000
  });

  try {
    await client.connect();
    const query = 'SELECT 1 FROM pg_database WHERE datname = $1;';
    const result = await client.query(query, [config.db_name]);
    return result.rows.length > 0;
  } catch {
    return false;
  } finally {
    try {
      await client.end();
    } catch {
      // Ignore close errors
    }
  }
}

module.exports = {
  // Main initialization function
  initializeTenantDatabase,

  // Individual operations
  waitForDatabaseReady,
  testDatabaseConnection,
  createExtensions,
  runInitSql,
  generateInitSql,

  // Schema and stats
  verifyDatabaseSchema,
  getDatabaseStats,

  // Destructive operations
  dropTenantDatabase,
  backupTenantDatabase,

  // Utilities
  executeSql,
  databaseExists,

  // Constants
  CONNECTION_TIMEOUT,
  CONNECTION_RETRY_INTERVAL,
  MAX_RETRIES,
  TEMPLATES_DIR,
  DEPLOYMENTS_DIR
};
