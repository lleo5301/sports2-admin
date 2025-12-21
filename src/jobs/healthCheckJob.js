/**
 * Health Check Cron Job
 * Schedules and runs automated health checks for all tenant deployments
 * Uses node-cron for scheduling and healthChecker service for actual checks
 */

const cron = require('node-cron');
const healthChecker = require('../services/healthChecker');
const Deployment = require('../models/Deployment');

// Cron job configuration defaults
const DEFAULT_CRON_SCHEDULE = process.env.HEALTH_CHECK_SCHEDULE || '*/5 * * * *'; // Every 5 minutes
const DEFAULT_CONCURRENCY = parseInt(process.env.HEALTH_CHECK_CONCURRENCY, 10) || 5;
const DEFAULT_TIMEOUT = parseInt(process.env.HEALTH_CHECK_TIMEOUT, 10) || 10000;

// Active cron job instance
let healthCheckTask = null;
let isRunning = false;
let lastRunTimestamp = null;
let lastRunResults = null;

/**
 * Runs health checks for all active deployments with monitoring enabled
 * @param {Object} options - Health check options
 * @returns {Promise<Object>} Health check results summary
 */
async function runHealthChecks(options = {}) {
  const {
    concurrency = DEFAULT_CONCURRENCY,
    timeout = DEFAULT_TIMEOUT,
    checkBackend = true,
    checkFrontend = true,
    checkDatabase = true,
    includeStats = false
  } = options;

  if (isRunning) {
    return {
      success: false,
      skipped: true,
      message: 'Health check already in progress',
      timestamp: new Date().toISOString()
    };
  }

  isRunning = true;
  const startTime = Date.now();

  try {
    // Fetch all active deployments with monitoring enabled
    const deployments = await Deployment.findAll({
      where: {
        status: 'active',
        monitoring_enabled: true
      }
    });

    if (deployments.length === 0) {
      const result = {
        success: true,
        message: 'No active deployments with monitoring enabled',
        deployments_checked: 0,
        duration_ms: Date.now() - startTime,
        timestamp: new Date().toISOString()
      };
      lastRunTimestamp = new Date();
      lastRunResults = result;
      return result;
    }

    // Run health checks in batches
    const healthResults = await healthChecker.checkMultipleTenantsHealth(
      deployments,
      {
        concurrency,
        timeout,
        checkBackend,
        checkFrontend,
        checkDatabase,
        includeStats
      }
    );

    // Update deployment health statuses in database
    const updatePromises = healthResults.map(async (result) => {
      try {
        const deployment = deployments.find(d => d.id === result.deployment_id);
        if (!deployment) return;

        // Map overall status to legacy health_status enum
        const legacyStatus = healthChecker.mapToLegacyStatus(result.overall_status);

        // Update each service health
        const serviceHealthUpdates = {};
        if (result.services) {
          for (const [serviceName, serviceResult] of Object.entries(result.services)) {
            serviceHealthUpdates[serviceName] = {
              status: serviceResult.status || 'unknown',
              last_check: serviceResult.checked_at || new Date().toISOString(),
              message: serviceResult.error || null,
              response_time_ms: serviceResult.responseTime || null
            };
          }
        }

        await deployment.update({
          health_status: legacyStatus,
          service_health: serviceHealthUpdates,
          last_activity: new Date()
        });
      } catch (updateError) {
        // Log but don't fail the entire batch for individual update errors
        if (process.env.NODE_ENV !== 'test') {
          process.stderr.write(
            `[HealthCheckJob] Failed to update deployment ${result.deployment_id}: ${updateError.message}\n`
          );
        }
      }
    });

    await Promise.all(updatePromises);

    // Create summary
    const summary = healthChecker.createHealthSummary(healthResults);

    const result = {
      success: true,
      deployments_checked: deployments.length,
      summary,
      duration_ms: Date.now() - startTime,
      timestamp: new Date().toISOString()
    };

    lastRunTimestamp = new Date();
    lastRunResults = result;

    return result;
  } catch (error) {
    const result = {
      success: false,
      error: error.message,
      duration_ms: Date.now() - startTime,
      timestamp: new Date().toISOString()
    };

    lastRunTimestamp = new Date();
    lastRunResults = result;

    throw error;
  } finally {
    isRunning = false;
  }
}

/**
 * Schedules automated health checks using cron
 * @param {Object} options - Scheduling options
 * @returns {Object} Scheduling result with task reference
 */
function scheduleHealthChecks(options = {}) {
  const {
    schedule = DEFAULT_CRON_SCHEDULE,
    runImmediately = false,
    ...healthCheckOptions
  } = options;

  // Validate cron expression
  if (!cron.validate(schedule)) {
    throw new Error(`Invalid cron expression: ${schedule}`);
  }

  // Stop existing task if running
  if (healthCheckTask) {
    healthCheckTask.stop();
    healthCheckTask = null;
  }

  // Create new cron task
  healthCheckTask = cron.schedule(schedule, async () => {
    try {
      await runHealthChecks(healthCheckOptions);
    } catch (error) {
      if (process.env.NODE_ENV !== 'test') {
        process.stderr.write(
          `[HealthCheckJob] Scheduled health check failed: ${error.message}\n`
        );
      }
    }
  }, {
    scheduled: true,
    timezone: process.env.TZ || 'America/New_York'
  });

  // Run immediately if requested
  if (runImmediately) {
    setImmediate(async () => {
      try {
        await runHealthChecks(healthCheckOptions);
      } catch (error) {
        if (process.env.NODE_ENV !== 'test') {
          process.stderr.write(
            `[HealthCheckJob] Initial health check failed: ${error.message}\n`
          );
        }
      }
    });
  }

  return {
    success: true,
    schedule,
    message: `Health checks scheduled with cron: ${schedule}`,
    runImmediately,
    timestamp: new Date().toISOString()
  };
}

/**
 * Stops scheduled health checks
 * @returns {Object} Stop result
 */
function stopHealthChecks() {
  if (healthCheckTask) {
    healthCheckTask.stop();
    healthCheckTask = null;
    return {
      success: true,
      message: 'Health check scheduling stopped',
      timestamp: new Date().toISOString()
    };
  }

  return {
    success: true,
    message: 'No health check task was running',
    timestamp: new Date().toISOString()
  };
}

/**
 * Gets the current status of the health check job
 * @returns {Object} Job status
 */
function getJobStatus() {
  return {
    isScheduled: healthCheckTask !== null,
    isRunning,
    lastRunTimestamp,
    lastRunResults,
    schedule: DEFAULT_CRON_SCHEDULE,
    timestamp: new Date().toISOString()
  };
}

/**
 * Checks if health checks are currently scheduled
 * @returns {boolean} True if scheduled
 */
function isScheduled() {
  return healthCheckTask !== null;
}

/**
 * Runs a single deployment health check and updates the database
 * @param {number} deploymentId - Deployment ID to check
 * @param {Object} options - Health check options
 * @returns {Promise<Object>} Health check result
 */
async function checkSingleDeployment(deploymentId, options = {}) {
  const deployment = await Deployment.findByPk(deploymentId);

  if (!deployment) {
    throw new Error(`Deployment ${deploymentId} not found`);
  }

  const result = await healthChecker.checkTenantHealth(deployment, options);

  // Update deployment health status
  const legacyStatus = healthChecker.mapToLegacyStatus(result.overall_status);
  const serviceHealthUpdates = {};

  if (result.services) {
    for (const [serviceName, serviceResult] of Object.entries(result.services)) {
      serviceHealthUpdates[serviceName] = {
        status: serviceResult.status || 'unknown',
        last_check: serviceResult.checked_at || new Date().toISOString(),
        message: serviceResult.error || null,
        response_time_ms: serviceResult.responseTime || null
      };
    }
  }

  await deployment.update({
    health_status: legacyStatus,
    service_health: serviceHealthUpdates,
    last_activity: new Date()
  });

  return result;
}

module.exports = {
  // Main functions
  scheduleHealthChecks,
  stopHealthChecks,
  runHealthChecks,

  // Status functions
  getJobStatus,
  isScheduled,

  // Single deployment check
  checkSingleDeployment,

  // Configuration
  DEFAULT_CRON_SCHEDULE,
  DEFAULT_CONCURRENCY,
  DEFAULT_TIMEOUT
};
