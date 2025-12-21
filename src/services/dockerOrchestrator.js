/**
 * Docker Orchestration Service
 * Manages Docker containers, networks, and volumes for tenant deployments
 * Based on patterns from coach-deployments/provision-coach.sh
 */

const Docker = require('dockerode');
const path = require('path');
const fs = require('fs').promises;
const configGenerator = require('./configGenerator');
const databaseProvisioner = require('./databaseProvisioner');
const templateEngine = require('../utils/templateEngine');
const portAllocator = require('../utils/portAllocator');
const secretGenerator = require('../utils/secretGenerator');

// Initialize Docker client
const docker = new Docker();

// Default paths
const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const TEMPLATES_DIR = path.resolve(__dirname, '..', '..', 'deployment-templates');
const DEPLOYMENTS_DIR = path.resolve(__dirname, '..', '..', 'deployments');

// Container naming conventions (matching provision-coach.sh pattern)
const CONTAINER_NAMES = {
  backend: (slug) => `${slug}_backend`,
  frontend: (slug) => `${slug}_frontend`,
  postgres: (slug) => `${slug}_postgres`
};

// Network and volume naming conventions
const NETWORK_NAME = (slug) => `${slug}_network`;
const VOLUME_NAMES = {
  postgres: (slug) => `${slug}_postgres_data`,
  uploads: (slug) => `${slug}_uploads`
};

// Health check configuration
const HEALTH_CHECK_TIMEOUT = 30000; // 30 seconds
const HEALTH_CHECK_INTERVAL = 2000; // 2 seconds

/**
 * Validates tenant slug format
 * @param {string} slug - Tenant slug to validate
 * @returns {Object} Validation result with isValid flag and errors
 */
function validateTenantSlug(slug) {
  const errors = [];

  if (!slug || typeof slug !== 'string') {
    return { isValid: false, errors: ['Tenant slug is required'] };
  }

  // Match provision-coach.sh validation pattern
  if (!/^[a-z][a-z0-9_-]*$/.test(slug)) {
    errors.push('Tenant slug must start with a letter and contain only lowercase letters, numbers, hyphens, and underscores');
  }

  if (slug.length > 50) {
    errors.push('Tenant slug must be 50 characters or less');
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * Creates a Docker network for tenant isolation
 * @param {string} tenantSlug - Unique tenant identifier
 * @returns {Promise<Object>} Created network info
 */
async function createNetwork(tenantSlug) {
  const networkName = NETWORK_NAME(tenantSlug);

  // Check if network already exists
  const networks = await docker.listNetworks({
    filters: JSON.stringify({ name: [networkName] })
  });

  if (networks.length > 0) {
    return { id: networks[0].Id, name: networkName, existed: true };
  }

  // Create new network
  const network = await docker.createNetwork({
    Name: networkName,
    Driver: 'bridge',
    Labels: {
      'tenant.slug': tenantSlug,
      'managed-by': 'admin-dashboard'
    }
  });

  return { id: network.id, name: networkName, existed: false };
}

/**
 * Creates Docker volumes for tenant data persistence
 * @param {string} tenantSlug - Unique tenant identifier
 * @returns {Promise<Object>} Created volumes info
 */
async function createVolumes(tenantSlug) {
  const volumeResults = {};

  for (const [key, getVolumeName] of Object.entries(VOLUME_NAMES)) {
    const volumeName = getVolumeName(tenantSlug);

    // Check if volume already exists
    const volumes = await docker.listVolumes({
      filters: JSON.stringify({ name: [volumeName] })
    });

    const existingVolume = volumes.Volumes?.find(v => v.Name === volumeName);

    if (existingVolume) {
      volumeResults[key] = { name: volumeName, existed: true };
    } else {
      await docker.createVolume({
        Name: volumeName,
        Labels: {
          'tenant.slug': tenantSlug,
          'managed-by': 'admin-dashboard'
        }
      });
      volumeResults[key] = { name: volumeName, existed: false };
    }
  }

  return volumeResults;
}

/**
 * Generates tenant deployment directory and configuration files
 * @param {Object} config - Tenant configuration
 * @returns {Promise<Object>} Generated file paths
 */
async function generateDeploymentFiles(config) {
  const tenantSlug = config.tenant_slug;
  const deploymentDir = path.join(DEPLOYMENTS_DIR, tenantSlug);

  // Create deployment directory
  await fs.mkdir(deploymentDir, { recursive: true });
  await fs.mkdir(path.join(deploymentDir, 'uploads'), { recursive: true });

  // Generate template variables
  const templateVars = configGenerator.generateTemplateVariables(config);

  // Generate docker-compose.yml from template
  const dockerComposeTemplate = path.join(TEMPLATES_DIR, 'docker-compose.template.yml');
  const dockerComposeContent = await templateEngine.renderFile(dockerComposeTemplate, templateVars);
  const dockerComposePath = path.join(deploymentDir, 'docker-compose.yml');
  await fs.writeFile(dockerComposePath, dockerComposeContent);

  // Generate .env file
  const envContent = configGenerator.generateEnvFile(config);
  const envPath = path.join(deploymentDir, '.env');
  await fs.writeFile(envPath, envContent);

  // Generate init-tenant.sql from template if it exists
  const initSqlTemplate = path.join(TEMPLATES_DIR, 'init-tenant.sql.template');
  try {
    const initSqlContent = await templateEngine.renderFile(initSqlTemplate, templateVars);
    const initSqlPath = path.join(deploymentDir, 'init-tenant.sql');
    await fs.writeFile(initSqlPath, initSqlContent);
  } catch (error) {
    if (error.message.includes('not found')) {
      // Template doesn't exist, skip
    } else {
      throw error;
    }
  }

  // Save port offset for future calculations
  const portOffsetPath = path.join(deploymentDir, '.port_offset');
  await fs.writeFile(portOffsetPath, String(config.port_offset || 0));

  return {
    deploymentDir,
    dockerComposePath,
    envPath
  };
}

/**
 * Pulls a Docker image if not available locally
 * @param {string} imageName - Image name to pull
 * @returns {Promise<void>}
 */
async function pullImage(imageName) {
  return new Promise((resolve, reject) => {
    docker.pull(imageName, (err, stream) => {
      if (err) {
        // Image might be local, try to continue
        resolve();
        return;
      }

      if (!stream) {
        resolve();
        return;
      }

      docker.modem.followProgress(stream, (err) => {
        if (err) {
          // Non-critical error, image might be local
          resolve();
        } else {
          resolve();
        }
      });
    });
  });
}

/**
 * Creates a PostgreSQL container for the tenant
 * @param {Object} config - Tenant configuration
 * @param {string} networkId - Docker network ID to attach
 * @returns {Promise<Object>} Created container info
 */
async function createPostgresContainer(config, networkId) {
  const containerName = CONTAINER_NAMES.postgres(config.tenant_slug);
  const volumeName = VOLUME_NAMES.postgres(config.tenant_slug);

  // Check if container already exists
  const containers = await docker.listContainers({
    all: true,
    filters: JSON.stringify({ name: [containerName] })
  });

  if (containers.length > 0) {
    return { id: containers[0].Id, name: containerName, existed: true };
  }

  // Pull postgres image
  await pullImage('postgres:15-alpine');

  // Create container
  const container = await docker.createContainer({
    Image: 'postgres:15-alpine',
    name: containerName,
    Env: [
      `POSTGRES_DB=${config.db_name}`,
      `POSTGRES_USER=${config.db_user}`,
      `POSTGRES_PASSWORD=${config.db_password}`,
      'PGDATA=/var/lib/postgresql/data/pgdata'
    ],
    ExposedPorts: {
      '5432/tcp': {}
    },
    HostConfig: {
      Binds: [
        `${volumeName}:/var/lib/postgresql/data`
      ],
      PortBindings: {
        '5432/tcp': [{ HostPort: String(config.db_port) }]
      },
      RestartPolicy: { Name: 'unless-stopped' }
    },
    Healthcheck: {
      Test: ['CMD-SHELL', `pg_isready -U ${config.db_user} -d ${config.db_name}`],
      Interval: 10000000000, // 10 seconds in nanoseconds
      Timeout: 5000000000, // 5 seconds
      Retries: 5
    },
    Labels: {
      'tenant.slug': config.tenant_slug,
      'tenant.service': 'postgres',
      'managed-by': 'admin-dashboard'
    },
    NetworkingConfig: {
      EndpointsConfig: {
        [NETWORK_NAME(config.tenant_slug)]: {
          NetworkID: networkId
        }
      }
    }
  });

  return { id: container.id, name: containerName, existed: false };
}

/**
 * Waits for a container to become healthy
 * @param {string} containerId - Container ID to check
 * @param {number} timeout - Maximum wait time in ms
 * @returns {Promise<boolean>} True if healthy, false if timeout
 */
async function waitForHealthy(containerId, timeout = HEALTH_CHECK_TIMEOUT) {
  const startTime = Date.now();

  while (Date.now() - startTime < timeout) {
    try {
      const container = docker.getContainer(containerId);
      const info = await container.inspect();

      const health = info.State.Health?.Status;
      if (health === 'healthy') {
        return true;
      }

      if (health === 'unhealthy') {
        return false;
      }
    } catch {
      // Container might not exist yet
    }

    await new Promise(resolve => setTimeout(resolve, HEALTH_CHECK_INTERVAL));
  }

  return false;
}

/**
 * Gets the status of a container
 * @param {string} containerName - Container name
 * @returns {Promise<Object>} Container status info
 */
async function getContainerStatus(containerName) {
  try {
    const containers = await docker.listContainers({
      all: true,
      filters: JSON.stringify({ name: [containerName] })
    });

    if (containers.length === 0) {
      return { exists: false, running: false, status: 'not_found' };
    }

    const containerInfo = containers[0];
    return {
      exists: true,
      id: containerInfo.Id,
      running: containerInfo.State === 'running',
      status: containerInfo.State,
      health: containerInfo.Status
    };
  } catch {
    return { exists: false, running: false, status: 'error' };
  }
}

/**
 * Gets the status of all tenant services
 * @param {string} tenantSlug - Tenant identifier
 * @returns {Promise<Object>} Status of all services
 */
async function getTenantStatus(tenantSlug) {
  const services = {};

  for (const [service, getContainerName] of Object.entries(CONTAINER_NAMES)) {
    services[service] = await getContainerStatus(getContainerName(tenantSlug));
  }

  // Check network
  const networkName = NETWORK_NAME(tenantSlug);
  const networks = await docker.listNetworks({
    filters: JSON.stringify({ name: [networkName] })
  });
  services.network = {
    exists: networks.length > 0,
    name: networkName
  };

  // Check volumes
  services.volumes = {};
  for (const [key, getVolumeName] of Object.entries(VOLUME_NAMES)) {
    const volumeName = getVolumeName(tenantSlug);
    const volumes = await docker.listVolumes({
      filters: JSON.stringify({ name: [volumeName] })
    });
    services.volumes[key] = {
      exists: volumes.Volumes?.some(v => v.Name === volumeName) || false,
      name: volumeName
    };
  }

  return services;
}

/**
 * Creates a complete tenant stack (network, volumes, containers)
 * @param {Object} config - Tenant configuration with slug, ports, credentials
 * @param {Object} options - Creation options
 * @returns {Promise<Object>} Created stack info with container IDs
 */
async function createTenantStack(config, options = {}) {
  const { startContainers = true } = options;

  // Validate tenant slug
  const validation = validateTenantSlug(config.tenant_slug);
  if (!validation.isValid) {
    throw new Error(`Invalid tenant slug: ${validation.errors.join(', ')}`);
  }

  // Normalize configuration
  const normalizedConfig = configGenerator.normalizeConfig(config);

  // Check if tenant already exists
  const existingStatus = await getTenantStatus(normalizedConfig.tenant_slug);
  if (existingStatus.postgres?.exists || existingStatus.backend?.exists) {
    throw new Error(`Tenant ${normalizedConfig.tenant_slug} already has existing containers`);
  }

  const result = {
    tenantSlug: normalizedConfig.tenant_slug,
    network: null,
    volumes: null,
    containers: {},
    files: null,
    started: false
  };

  try {
    // Create network
    result.network = await createNetwork(normalizedConfig.tenant_slug);

    // Create volumes
    result.volumes = await createVolumes(normalizedConfig.tenant_slug);

    // Generate deployment files
    result.files = await generateDeploymentFiles(normalizedConfig);

    // Create PostgreSQL container
    result.containers.postgres = await createPostgresContainer(
      normalizedConfig,
      result.network.id
    );

    if (startContainers) {
      // Start PostgreSQL
      const postgresContainer = docker.getContainer(result.containers.postgres.id);
      await postgresContainer.start();

      // Wait for PostgreSQL to be healthy
      const postgresHealthy = await waitForHealthy(result.containers.postgres.id);
      if (!postgresHealthy) {
        throw new Error('PostgreSQL container failed to become healthy');
      }

      // Initialize tenant database (extensions, init SQL)
      try {
        const dbInitResult = await databaseProvisioner.initializeTenantDatabase(normalizedConfig, {
          waitForReady: true,
          runInit: true,
          timeout: HEALTH_CHECK_TIMEOUT
        });
        result.databaseInitialized = dbInitResult.success;
        result.databaseInitResult = dbInitResult;
      } catch (dbError) {
        // Database initialization failed, but container is running
        // Log the error but don't fail the whole deployment
        result.databaseInitialized = false;
        result.databaseInitError = dbError.message;
      }

      result.started = true;
    }

    return result;
  } catch (error) {
    // Rollback on failure
    await destroyTenantStack(normalizedConfig.tenant_slug, { force: true });
    throw error;
  }
}

/**
 * Starts all containers for a tenant
 * @param {string} tenantSlug - Tenant identifier
 * @returns {Promise<Object>} Start results for each service
 */
async function startTenantStack(tenantSlug) {
  const results = {};

  for (const [service, getContainerName] of Object.entries(CONTAINER_NAMES)) {
    const containerName = getContainerName(tenantSlug);
    try {
      const status = await getContainerStatus(containerName);
      if (status.exists && !status.running) {
        const container = docker.getContainer(status.id);
        await container.start();
        results[service] = { started: true };
      } else if (status.running) {
        results[service] = { started: false, reason: 'already_running' };
      } else {
        results[service] = { started: false, reason: 'not_found' };
      }
    } catch (error) {
      results[service] = { started: false, error: error.message };
    }
  }

  return results;
}

/**
 * Stops all containers for a tenant
 * @param {string} tenantSlug - Tenant identifier
 * @param {Object} options - Stop options
 * @returns {Promise<Object>} Stop results for each service
 */
async function stopTenantStack(tenantSlug, options = {}) {
  const { timeout = 10 } = options;
  const results = {};

  for (const [service, getContainerName] of Object.entries(CONTAINER_NAMES)) {
    const containerName = getContainerName(tenantSlug);
    try {
      const status = await getContainerStatus(containerName);
      if (status.exists && status.running) {
        const container = docker.getContainer(status.id);
        await container.stop({ t: timeout });
        results[service] = { stopped: true };
      } else if (!status.running && status.exists) {
        results[service] = { stopped: false, reason: 'already_stopped' };
      } else {
        results[service] = { stopped: false, reason: 'not_found' };
      }
    } catch (error) {
      results[service] = { stopped: false, error: error.message };
    }
  }

  return results;
}

/**
 * Restarts all containers for a tenant
 * @param {string} tenantSlug - Tenant identifier
 * @param {Object} options - Restart options
 * @returns {Promise<Object>} Restart results
 */
async function restartTenantStack(tenantSlug, options = {}) {
  const stopResult = await stopTenantStack(tenantSlug, options);
  const startResult = await startTenantStack(tenantSlug);

  return {
    stopped: stopResult,
    started: startResult
  };
}

/**
 * Destroys a tenant stack (containers, network, optionally volumes)
 * @param {string} tenantSlug - Tenant identifier
 * @param {Object} options - Destruction options
 * @returns {Promise<Object>} Destruction results
 */
async function destroyTenantStack(tenantSlug, options = {}) {
  const { force = false, removeVolumes = true } = options;
  const results = {
    containers: {},
    network: null,
    volumes: {}
  };

  // Stop and remove containers
  for (const [service, getContainerName] of Object.entries(CONTAINER_NAMES)) {
    const containerName = getContainerName(tenantSlug);
    try {
      const containers = await docker.listContainers({
        all: true,
        filters: JSON.stringify({ name: [containerName] })
      });

      for (const containerInfo of containers) {
        const container = docker.getContainer(containerInfo.Id);

        // Stop if running
        if (containerInfo.State === 'running') {
          try {
            await container.stop({ t: force ? 0 : 10 });
          } catch {
            // Ignore stop errors if force
          }
        }

        // Remove container
        await container.remove({ force: force });
        results.containers[service] = { removed: true };
      }

      if (containers.length === 0) {
        results.containers[service] = { removed: false, reason: 'not_found' };
      }
    } catch (error) {
      results.containers[service] = { removed: false, error: error.message };
    }
  }

  // Remove network
  const networkName = NETWORK_NAME(tenantSlug);
  try {
    const networks = await docker.listNetworks({
      filters: JSON.stringify({ name: [networkName] })
    });

    for (const networkInfo of networks) {
      if (networkInfo.Name === networkName) {
        const network = docker.getNetwork(networkInfo.Id);
        await network.remove();
        results.network = { removed: true };
      }
    }

    if (!results.network) {
      results.network = { removed: false, reason: 'not_found' };
    }
  } catch (error) {
    results.network = { removed: false, error: error.message };
  }

  // Remove volumes if requested
  if (removeVolumes) {
    for (const [key, getVolumeName] of Object.entries(VOLUME_NAMES)) {
      const volumeName = getVolumeName(tenantSlug);
      try {
        const volumes = await docker.listVolumes({
          filters: JSON.stringify({ name: [volumeName] })
        });

        const existingVolume = volumes.Volumes?.find(v => v.Name === volumeName);
        if (existingVolume) {
          const volume = docker.getVolume(volumeName);
          await volume.remove({ force: force });
          results.volumes[key] = { removed: true };
        } else {
          results.volumes[key] = { removed: false, reason: 'not_found' };
        }
      } catch (error) {
        results.volumes[key] = { removed: false, error: error.message };
      }
    }
  }

  // Remove deployment directory
  const deploymentDir = path.join(DEPLOYMENTS_DIR, tenantSlug);
  try {
    await fs.rm(deploymentDir, { recursive: true, force: true });
    results.files = { removed: true };
  } catch {
    results.files = { removed: false, reason: 'not_found_or_error' };
  }

  return results;
}

/**
 * Gets container logs for a tenant service
 * @param {string} tenantSlug - Tenant identifier
 * @param {string} service - Service name (backend, frontend, postgres)
 * @param {Object} options - Log options
 * @returns {Promise<string>} Container logs
 */
async function getContainerLogs(tenantSlug, service, options = {}) {
  const { tail = 100, since = 0, timestamps = true } = options;

  const getContainerName = CONTAINER_NAMES[service];
  if (!getContainerName) {
    throw new Error(`Unknown service: ${service}`);
  }

  const containerName = getContainerName(tenantSlug);
  const status = await getContainerStatus(containerName);

  if (!status.exists) {
    throw new Error(`Container ${containerName} not found`);
  }

  const container = docker.getContainer(status.id);
  const logsStream = await container.logs({
    stdout: true,
    stderr: true,
    tail: tail,
    since: since,
    timestamps: timestamps
  });

  // Convert buffer to string
  return logsStream.toString('utf8');
}

/**
 * Executes a command inside a tenant container
 * @param {string} tenantSlug - Tenant identifier
 * @param {string} service - Service name
 * @param {string[]} command - Command to execute
 * @returns {Promise<Object>} Execution result
 */
async function execInContainer(tenantSlug, service, command) {
  const getContainerName = CONTAINER_NAMES[service];
  if (!getContainerName) {
    throw new Error(`Unknown service: ${service}`);
  }

  const containerName = getContainerName(tenantSlug);
  const status = await getContainerStatus(containerName);

  if (!status.exists || !status.running) {
    throw new Error(`Container ${containerName} is not running`);
  }

  const container = docker.getContainer(status.id);
  const exec = await container.exec({
    Cmd: command,
    AttachStdout: true,
    AttachStderr: true
  });

  const stream = await exec.start({ Detach: false });
  const chunks = [];

  return new Promise((resolve, reject) => {
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('end', async () => {
      try {
        const info = await exec.inspect();
        resolve({
          exitCode: info.ExitCode,
          output: Buffer.concat(chunks).toString('utf8')
        });
      } catch (error) {
        reject(error);
      }
    });
    stream.on('error', reject);
  });
}

/**
 * Lists all tenant deployments managed by the orchestrator
 * @returns {Promise<Object[]>} Array of tenant deployment info
 */
async function listManagedTenants() {
  const containers = await docker.listContainers({
    all: true,
    filters: JSON.stringify({
      label: ['managed-by=admin-dashboard']
    })
  });

  // Group by tenant slug
  const tenants = new Map();

  for (const container of containers) {
    const tenantSlug = container.Labels['tenant.slug'];
    const service = container.Labels['tenant.service'];

    if (!tenantSlug) continue;

    if (!tenants.has(tenantSlug)) {
      tenants.set(tenantSlug, {
        tenant_slug: tenantSlug,
        services: {},
        running: false
      });
    }

    const tenant = tenants.get(tenantSlug);
    tenant.services[service] = {
      id: container.Id,
      name: container.Names[0]?.replace(/^\//, ''),
      state: container.State,
      status: container.Status
    };

    if (container.State === 'running') {
      tenant.running = true;
    }
  }

  return Array.from(tenants.values());
}

/**
 * Gets Docker system information
 * @returns {Promise<Object>} Docker system info
 */
async function getDockerInfo() {
  const info = await docker.info();
  return {
    containers: info.Containers,
    containersRunning: info.ContainersRunning,
    containersStopped: info.ContainersStopped,
    images: info.Images,
    serverVersion: info.ServerVersion,
    operatingSystem: info.OperatingSystem,
    architecture: info.Architecture,
    memTotal: info.MemTotal,
    cpus: info.NCPU
  };
}

/**
 * Checks Docker connection health
 * @returns {Promise<boolean>} True if Docker is accessible
 */
async function checkDockerConnection() {
  try {
    await docker.ping();
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  // Core stack operations
  createTenantStack,
  startTenantStack,
  stopTenantStack,
  restartTenantStack,
  destroyTenantStack,

  // Status and monitoring
  getTenantStatus,
  getContainerStatus,
  getContainerLogs,

  // Container operations
  execInContainer,
  listManagedTenants,

  // Infrastructure helpers
  createNetwork,
  createVolumes,
  generateDeploymentFiles,

  // Docker system
  getDockerInfo,
  checkDockerConnection,

  // Database provisioning
  databaseProvisioner,

  // Utilities
  validateTenantSlug,
  waitForHealthy,

  // Constants
  CONTAINER_NAMES,
  NETWORK_NAME,
  VOLUME_NAMES,
  TEMPLATES_DIR,
  DEPLOYMENTS_DIR
};
