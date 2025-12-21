/**
 * Deployment Controller
 * Handles tenant provisioning, update, and destroy operations
 * Integrates with Docker orchestrator for container management
 */

const { Op } = require('sequelize');
const { Deployment } = require('../models');
const dockerOrchestrator = require('../services/dockerOrchestrator');
const configGenerator = require('../services/configGenerator');
const portAllocator = require('../utils/portAllocator');
const secretGenerator = require('../utils/secretGenerator');

// Default server host for deployments
const DEFAULT_SERVER_HOST = process.env.DEPLOYMENT_SERVER_HOST || 'localhost';

// Lock map to prevent concurrent operations on same tenant
const deploymentLocks = new Map();

/**
 * Acquires a lock for a deployment operation
 * @param {string} tenantSlug - Tenant identifier
 * @returns {boolean} True if lock acquired, false if already locked
 */
function acquireLock(tenantSlug) {
  if (deploymentLocks.has(tenantSlug)) {
    return false;
  }
  deploymentLocks.set(tenantSlug, Date.now());
  return true;
}

/**
 * Releases a lock for a deployment operation
 * @param {string} tenantSlug - Tenant identifier
 */
function releaseLock(tenantSlug) {
  deploymentLocks.delete(tenantSlug);
}

/**
 * Extracts used port offsets from existing deployments
 * @returns {Promise<number[]>} Array of used port offsets
 */
async function getUsedPortOffsets() {
  const deployments = await Deployment.findAll({
    where: {
      status: { [Op.notIn]: ['destroyed', 'failed'] },
      ports: { [Op.not]: null }
    },
    attributes: ['ports']
  });

  const offsets = [];
  for (const deployment of deployments) {
    if (deployment.ports?.backend) {
      // Calculate offset from base port
      const offset = deployment.ports.backend - portAllocator.DEFAULT_BASE_PORTS.backend;
      if (offset > 0) {
        offsets.push(offset);
      }
    }
  }

  return offsets;
}

/**
 * Provisions a new tenant deployment
 * Creates Docker containers, network, volumes, and initializes the database
 *
 * @param {Object} params - Provisioning parameters
 * @param {string} params.deploymentId - ID of the deployment record
 * @param {Object} params.adminUser - Admin user performing the operation
 * @param {Object} options - Optional configuration overrides
 * @returns {Promise<Object>} Provisioning result with container info
 */
async function provisionTenant(params, options = {}) {
  const { deploymentId, adminUser } = params;
  const { serverHost = DEFAULT_SERVER_HOST } = options;

  // Fetch deployment record
  const deployment = await Deployment.findByPk(deploymentId);
  if (!deployment) {
    throw new Error('Deployment not found');
  }

  const tenantSlug = deployment.getTenantSlug();

  // Check if deployment can be provisioned
  if (!deployment.canBeProvisioned()) {
    throw new Error(`Deployment cannot be provisioned in current status: ${deployment.status}`);
  }

  // Acquire lock to prevent concurrent provisioning
  if (!acquireLock(tenantSlug)) {
    throw new Error(`Deployment ${tenantSlug} is already being processed`);
  }

  try {
    // Update status to provisioning
    await deployment.updateStatus('provisioning');

    // Check Docker connection
    const dockerConnected = await dockerOrchestrator.checkDockerConnection();
    if (!dockerConnected) {
      throw new Error('Cannot connect to Docker daemon');
    }

    // Allocate ports for the tenant
    const usedOffsets = await getUsedPortOffsets();
    const portAllocation = portAllocator.allocateTenantPorts(usedOffsets);

    // Prepare tenant configuration
    const tenantConfig = {
      tenant_slug: tenantSlug,
      tenant_name: deployment.display_name,
      tenant_id: deployment.id.toString(),
      db_name: deployment.database_name,
      db_user: `${tenantSlug}_user`,
      db_password: secretGenerator.generateDbPassword(),
      db_host: dockerOrchestrator.CONTAINER_NAMES.postgres(tenantSlug),
      db_port: portAllocation.ports.database,
      backend_port: portAllocation.ports.backend,
      frontend_port: portAllocation.ports.frontend,
      port_offset: portAllocation.offset,
      jwt_secret: secretGenerator.generateJwtSecret(),
      domain: deployment.domain || deployment.subdomain ?
        `${deployment.subdomain}.theprogram1814.com` :
        configGenerator.DEFAULT_DOMAIN,
      contact_email: deployment.contact_email,
      contact_name: deployment.contact_name,
      organization: deployment.organization
    };

    // Validate configuration
    const configValidation = configGenerator.validateConfig(tenantConfig);
    if (!configValidation.isValid) {
      throw new Error(`Invalid configuration: ${configValidation.errors.join(', ')}`);
    }

    // Create tenant stack (network, volumes, containers)
    const stackResult = await dockerOrchestrator.createTenantStack(tenantConfig, {
      startContainers: true
    });

    // Update deployment with container and port information
    await deployment.update({
      server_host: serverHost,
      ports: portAllocation.ports,
      container_ids: {
        postgres: stackResult.containers.postgres?.id,
        backend: stackResult.containers.backend?.id,
        frontend: stackResult.containers.frontend?.id
      },
      network_id: stackResult.network?.id,
      volume_ids: {
        postgres: stackResult.volumes?.postgres?.name,
        uploads: stackResult.volumes?.uploads?.name
      },
      // Store hashes of secrets, not plaintext (security requirement)
      secrets: {
        db_password_set: true,
        jwt_secret_set: true
      },
      last_deployed_at: new Date(),
      deployment_error: null,
      updated_by: adminUser?.id
    });

    // Wait for services to be healthy
    const tenantStatus = await dockerOrchestrator.getTenantStatus(tenantSlug);

    // Update service health status
    for (const [service, status] of Object.entries(tenantStatus)) {
      if (['backend', 'frontend', 'postgres'].includes(service)) {
        const healthStatus = status.running ? 'healthy' : 'warning';
        await deployment.updateServiceHealth(
          service === 'postgres' ? 'database' : service,
          healthStatus,
          status.health || status.status
        );
      }
    }

    // Mark deployment as active
    await deployment.updateStatus('active');

    // Prepare response URLs
    const frontendUrl = deployment.domain ?
      `https://${deployment.domain}` :
      deployment.subdomain ?
        `https://${deployment.subdomain}.theprogram1814.com` :
        `http://${serverHost}:${portAllocation.ports.frontend}`;

    const backendUrl = deployment.domain ?
      `https://api.${deployment.domain}` :
      `http://${serverHost}:${portAllocation.ports.backend}`;

    return {
      success: true,
      deployment_id: deployment.id,
      tenant_slug: tenantSlug,
      status: 'active',
      services: {
        backend: {
          container_id: stackResult.containers.postgres?.id,
          port: portAllocation.ports.backend,
          url: backendUrl
        },
        frontend: {
          port: portAllocation.ports.frontend,
          url: frontendUrl
        },
        database: {
          container_id: stackResult.containers.postgres?.id,
          port: portAllocation.ports.database,
          name: tenantConfig.db_name
        }
      },
      network: {
        id: stackResult.network?.id,
        name: dockerOrchestrator.NETWORK_NAME(tenantSlug)
      },
      volumes: stackResult.volumes,
      provisioned_at: new Date().toISOString()
    };

  } catch (error) {
    // Update deployment status to failed with error message
    await deployment.updateStatus('failed', error.message);

    // Attempt to rollback - clean up any partial resources
    try {
      await dockerOrchestrator.destroyTenantStack(tenantSlug, {
        force: true,
        removeVolumes: true
      });
    } catch (cleanupError) {
      // Log cleanup error but don't throw - original error is more important
    }

    throw error;
  } finally {
    // Always release the lock
    releaseLock(tenantSlug);
  }
}

/**
 * Updates an existing tenant deployment
 * Restarts containers with new configuration or pulls updated images
 *
 * @param {Object} params - Update parameters
 * @param {string} params.deploymentId - ID of the deployment record
 * @param {Object} params.adminUser - Admin user performing the operation
 * @param {Object} params.updates - Configuration updates to apply
 * @returns {Promise<Object>} Update result
 */
async function updateTenant(params, options = {}) {
  const { deploymentId, adminUser, updates = {} } = params;
  const { restartServices = true, runMigrations = false } = options;

  // Fetch deployment record
  const deployment = await Deployment.findByPk(deploymentId);
  if (!deployment) {
    throw new Error('Deployment not found');
  }

  const tenantSlug = deployment.getTenantSlug();

  // Check if deployment can be updated
  if (!deployment.canBeUpdated()) {
    throw new Error(`Deployment cannot be updated in current status: ${deployment.status}`);
  }

  // Acquire lock to prevent concurrent operations
  if (!acquireLock(tenantSlug)) {
    throw new Error(`Deployment ${tenantSlug} is already being processed`);
  }

  try {
    // Update status to updating
    await deployment.updateStatus('updating');

    // Check Docker connection
    const dockerConnected = await dockerOrchestrator.checkDockerConnection();
    if (!dockerConnected) {
      throw new Error('Cannot connect to Docker daemon');
    }

    let restartResult = null;
    if (restartServices) {
      // Restart the tenant stack
      restartResult = await dockerOrchestrator.restartTenantStack(tenantSlug);
    }

    // Get updated tenant status
    const tenantStatus = await dockerOrchestrator.getTenantStatus(tenantSlug);

    // Update service health status
    for (const [service, status] of Object.entries(tenantStatus)) {
      if (['backend', 'frontend', 'postgres'].includes(service)) {
        const healthStatus = status.running ? 'healthy' : 'warning';
        await deployment.updateServiceHealth(
          service === 'postgres' ? 'database' : service,
          healthStatus,
          status.health || status.status
        );
      }
    }

    // Update deployment record
    await deployment.update({
      last_deployed_at: new Date(),
      deployment_error: null,
      updated_by: adminUser?.id,
      ...updates
    });

    // Mark deployment as active
    await deployment.updateStatus('active');

    return {
      success: true,
      deployment_id: deployment.id,
      tenant_slug: tenantSlug,
      status: 'active',
      services_restarted: restartResult,
      migrations_run: runMigrations,
      updated_at: new Date().toISOString()
    };

  } catch (error) {
    // Update deployment status to failed with error message
    await deployment.updateStatus('failed', error.message);
    throw error;
  } finally {
    // Always release the lock
    releaseLock(tenantSlug);
  }
}

/**
 * Destroys a tenant deployment
 * Stops and removes all containers, networks, and optionally volumes
 *
 * @param {Object} params - Destroy parameters
 * @param {string} params.deploymentId - ID of the deployment record
 * @param {Object} params.adminUser - Admin user performing the operation
 * @param {Object} options - Destruction options
 * @returns {Promise<Object>} Destruction result
 */
async function destroyTenant(params, options = {}) {
  const { deploymentId, adminUser } = params;
  const {
    removeVolumes = true,
    force = false,
    backupFirst = true
  } = options;

  // Fetch deployment record
  const deployment = await Deployment.findByPk(deploymentId);
  if (!deployment) {
    throw new Error('Deployment not found');
  }

  const tenantSlug = deployment.getTenantSlug();

  // Check if deployment can be destroyed
  if (!deployment.canBeDestroyed()) {
    throw new Error(`Deployment cannot be destroyed in current status: ${deployment.status}`);
  }

  // Acquire lock to prevent concurrent operations
  if (!acquireLock(tenantSlug)) {
    throw new Error(`Deployment ${tenantSlug} is already being processed`);
  }

  try {
    // Update status to destroying
    await deployment.updateStatus('destroying');

    // Check Docker connection
    const dockerConnected = await dockerOrchestrator.checkDockerConnection();
    if (!dockerConnected) {
      throw new Error('Cannot connect to Docker daemon');
    }

    // Destroy the tenant stack
    const destroyResult = await dockerOrchestrator.destroyTenantStack(tenantSlug, {
      force,
      removeVolumes
    });

    // Update deployment record to destroyed status
    await deployment.update({
      status: 'destroyed',
      container_ids: {},
      network_id: null,
      volume_ids: removeVolumes ? {} : deployment.volume_ids,
      deployment_error: null,
      updated_by: adminUser?.id
    });

    // Update all service health to unknown
    await deployment.updateServiceHealth('backend', 'unknown', 'Deployment destroyed');
    await deployment.updateServiceHealth('frontend', 'unknown', 'Deployment destroyed');
    await deployment.updateServiceHealth('database', 'unknown', 'Deployment destroyed');

    return {
      success: true,
      deployment_id: deployment.id,
      tenant_slug: tenantSlug,
      status: 'destroyed',
      resources_removed: destroyResult,
      volumes_removed: removeVolumes,
      destroyed_at: new Date().toISOString()
    };

  } catch (error) {
    // Update deployment status to failed with error message
    await deployment.updateStatus('failed', error.message);
    throw error;
  } finally {
    // Always release the lock
    releaseLock(tenantSlug);
  }
}

/**
 * Gets the current status and health of a tenant deployment
 *
 * @param {string} deploymentId - ID of the deployment record
 * @returns {Promise<Object>} Deployment status and health info
 */
async function getTenantStatus(deploymentId) {
  const deployment = await Deployment.findByPk(deploymentId);
  if (!deployment) {
    throw new Error('Deployment not found');
  }

  const tenantSlug = deployment.getTenantSlug();

  // Get Docker status if deployment is active
  let dockerStatus = null;
  if (['active', 'updating', 'maintenance'].includes(deployment.status)) {
    try {
      dockerStatus = await dockerOrchestrator.getTenantStatus(tenantSlug);
    } catch (error) {
      dockerStatus = { error: error.message };
    }
  }

  return {
    deployment_id: deployment.id,
    tenant_slug: tenantSlug,
    status: deployment.status,
    health_status: deployment.health_status,
    service_health: deployment.service_health,
    docker_status: dockerStatus,
    ports: deployment.ports,
    server_host: deployment.server_host,
    last_deployed_at: deployment.last_deployed_at,
    deployment_error: deployment.deployment_error
  };
}

/**
 * Starts a stopped tenant deployment
 *
 * @param {string} deploymentId - ID of the deployment record
 * @param {Object} adminUser - Admin user performing the operation
 * @returns {Promise<Object>} Start result
 */
async function startTenant(deploymentId, adminUser) {
  const deployment = await Deployment.findByPk(deploymentId);
  if (!deployment) {
    throw new Error('Deployment not found');
  }

  const tenantSlug = deployment.getTenantSlug();

  if (!acquireLock(tenantSlug)) {
    throw new Error(`Deployment ${tenantSlug} is already being processed`);
  }

  try {
    const startResult = await dockerOrchestrator.startTenantStack(tenantSlug);

    // Update status to active
    await deployment.updateStatus('active');
    await deployment.update({ updated_by: adminUser?.id });

    return {
      success: true,
      deployment_id: deployment.id,
      tenant_slug: tenantSlug,
      services_started: startResult
    };

  } finally {
    releaseLock(tenantSlug);
  }
}

/**
 * Stops a running tenant deployment
 *
 * @param {string} deploymentId - ID of the deployment record
 * @param {Object} adminUser - Admin user performing the operation
 * @returns {Promise<Object>} Stop result
 */
async function stopTenant(deploymentId, adminUser) {
  const deployment = await Deployment.findByPk(deploymentId);
  if (!deployment) {
    throw new Error('Deployment not found');
  }

  const tenantSlug = deployment.getTenantSlug();

  if (!acquireLock(tenantSlug)) {
    throw new Error(`Deployment ${tenantSlug} is already being processed`);
  }

  try {
    const stopResult = await dockerOrchestrator.stopTenantStack(tenantSlug);

    // Update status to inactive
    await deployment.updateStatus('inactive');
    await deployment.update({ updated_by: adminUser?.id });

    return {
      success: true,
      deployment_id: deployment.id,
      tenant_slug: tenantSlug,
      services_stopped: stopResult
    };

  } finally {
    releaseLock(tenantSlug);
  }
}

/**
 * Gets container logs for a tenant service
 *
 * @param {string} deploymentId - ID of the deployment record
 * @param {string} service - Service name (backend, frontend, postgres)
 * @param {Object} options - Log options
 * @returns {Promise<Object>} Log content
 */
async function getTenantLogs(deploymentId, service, options = {}) {
  const deployment = await Deployment.findByPk(deploymentId);
  if (!deployment) {
    throw new Error('Deployment not found');
  }

  const tenantSlug = deployment.getTenantSlug();
  const logs = await dockerOrchestrator.getContainerLogs(tenantSlug, service, options);

  return {
    deployment_id: deployment.id,
    tenant_slug: tenantSlug,
    service,
    logs
  };
}

/**
 * Lists all managed tenant deployments with their Docker status
 *
 * @returns {Promise<Object[]>} Array of deployment info with Docker status
 */
async function listManagedDeployments() {
  // Get all non-destroyed deployments
  const deployments = await Deployment.findAll({
    where: {
      status: { [Op.notIn]: ['destroyed'] }
    },
    attributes: ['id', 'name', 'display_name', 'status', 'server_host', 'ports', 'health_status']
  });

  // Get Docker status for all managed tenants
  let managedTenants = [];
  try {
    managedTenants = await dockerOrchestrator.listManagedTenants();
  } catch (error) {
    // Docker may not be available
  }

  // Create a map for quick lookup
  const dockerStatusMap = new Map();
  for (const tenant of managedTenants) {
    dockerStatusMap.set(tenant.tenant_slug, tenant);
  }

  // Combine deployment info with Docker status
  return deployments.map(deployment => ({
    id: deployment.id,
    name: deployment.name,
    display_name: deployment.display_name,
    status: deployment.status,
    health_status: deployment.health_status,
    server_host: deployment.server_host,
    ports: deployment.ports,
    docker_status: dockerStatusMap.get(deployment.name) || null
  }));
}

module.exports = {
  // Core lifecycle operations
  provisionTenant,
  updateTenant,
  destroyTenant,

  // Status and health
  getTenantStatus,

  // Container control
  startTenant,
  stopTenant,

  // Logs and monitoring
  getTenantLogs,
  listManagedDeployments,

  // Utilities
  getUsedPortOffsets,
  acquireLock,
  releaseLock
};
