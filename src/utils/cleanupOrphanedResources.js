/**
 * Cleanup Utility for Orphaned Docker Resources
 * Identifies and removes Docker containers, networks, and volumes
 * that are managed by admin-dashboard but not tracked in the database
 */

const Docker = require('dockerode');

// Initialize Docker client
const docker = new Docker();

// Label used to identify managed resources
const MANAGED_BY_LABEL = 'managed-by=admin-dashboard';
const TENANT_SLUG_LABEL = 'tenant.slug';

/**
 * Lists all containers managed by admin-dashboard
 * @returns {Promise<Object[]>} Array of container info objects
 */
async function listManagedContainers() {
  const containers = await docker.listContainers({
    all: true,
    filters: JSON.stringify({
      label: [MANAGED_BY_LABEL]
    })
  });

  return containers.map(container => ({
    id: container.Id,
    names: container.Names.map(n => n.replace(/^\//, '')),
    state: container.State,
    status: container.Status,
    tenantSlug: container.Labels[TENANT_SLUG_LABEL] || null,
    service: container.Labels['tenant.service'] || null
  }));
}

/**
 * Lists all networks managed by admin-dashboard
 * @returns {Promise<Object[]>} Array of network info objects
 */
async function listManagedNetworks() {
  const networks = await docker.listNetworks({
    filters: JSON.stringify({
      label: [MANAGED_BY_LABEL]
    })
  });

  return networks.map(network => ({
    id: network.Id,
    name: network.Name,
    tenantSlug: network.Labels?.[TENANT_SLUG_LABEL] || null
  }));
}

/**
 * Lists all volumes managed by admin-dashboard
 * @returns {Promise<Object[]>} Array of volume info objects
 */
async function listManagedVolumes() {
  const volumes = await docker.listVolumes({
    filters: JSON.stringify({
      label: [MANAGED_BY_LABEL]
    })
  });

  return (volumes.Volumes || []).map(volume => ({
    name: volume.Name,
    tenantSlug: volume.Labels?.[TENANT_SLUG_LABEL] || null
  }));
}

/**
 * Finds orphaned containers not tracked by any active tenant
 * @param {string[]} activeTenantSlugs - Array of tenant slugs with active deployments
 * @returns {Promise<Object[]>} Array of orphaned container info
 */
async function findOrphanedContainers(activeTenantSlugs) {
  if (!Array.isArray(activeTenantSlugs)) {
    throw new Error('activeTenantSlugs must be an array');
  }

  const activeSet = new Set(activeTenantSlugs);
  const containers = await listManagedContainers();

  return containers.filter(container => {
    // Container is orphaned if it has no tenant slug or tenant slug is not active
    return !container.tenantSlug || !activeSet.has(container.tenantSlug);
  });
}

/**
 * Finds orphaned networks not tracked by any active tenant
 * @param {string[]} activeTenantSlugs - Array of tenant slugs with active deployments
 * @returns {Promise<Object[]>} Array of orphaned network info
 */
async function findOrphanedNetworks(activeTenantSlugs) {
  if (!Array.isArray(activeTenantSlugs)) {
    throw new Error('activeTenantSlugs must be an array');
  }

  const activeSet = new Set(activeTenantSlugs);
  const networks = await listManagedNetworks();

  return networks.filter(network => {
    return !network.tenantSlug || !activeSet.has(network.tenantSlug);
  });
}

/**
 * Finds orphaned volumes not tracked by any active tenant
 * @param {string[]} activeTenantSlugs - Array of tenant slugs with active deployments
 * @returns {Promise<Object[]>} Array of orphaned volume info
 */
async function findOrphanedVolumes(activeTenantSlugs) {
  if (!Array.isArray(activeTenantSlugs)) {
    throw new Error('activeTenantSlugs must be an array');
  }

  const activeSet = new Set(activeTenantSlugs);
  const volumes = await listManagedVolumes();

  return volumes.filter(volume => {
    return !volume.tenantSlug || !activeSet.has(volume.tenantSlug);
  });
}

/**
 * Removes an orphaned container
 * @param {string} containerId - Container ID to remove
 * @param {Object} options - Removal options
 * @param {boolean} options.force - Force remove running container
 * @returns {Promise<Object>} Result of removal operation
 */
async function removeOrphanedContainer(containerId, options = {}) {
  const { force = false } = options;

  try {
    const container = docker.getContainer(containerId);
    const info = await container.inspect();

    // Stop container if running
    if (info.State.Running) {
      if (!force) {
        return {
          removed: false,
          reason: 'container_running',
          message: 'Container is running. Use force option to remove.'
        };
      }
      await container.stop({ t: 5 });
    }

    await container.remove({ force });
    return { removed: true, containerId };
  } catch (error) {
    return {
      removed: false,
      reason: 'error',
      message: error.message,
      containerId
    };
  }
}

/**
 * Removes an orphaned network
 * @param {string} networkId - Network ID to remove
 * @returns {Promise<Object>} Result of removal operation
 */
async function removeOrphanedNetwork(networkId) {
  try {
    const network = docker.getNetwork(networkId);
    await network.remove();
    return { removed: true, networkId };
  } catch (error) {
    return {
      removed: false,
      reason: 'error',
      message: error.message,
      networkId
    };
  }
}

/**
 * Removes an orphaned volume
 * @param {string} volumeName - Volume name to remove
 * @param {Object} options - Removal options
 * @param {boolean} options.force - Force remove volume
 * @returns {Promise<Object>} Result of removal operation
 */
async function removeOrphanedVolume(volumeName, options = {}) {
  const { force = false } = options;

  try {
    const volume = docker.getVolume(volumeName);
    await volume.remove({ force });
    return { removed: true, volumeName };
  } catch (error) {
    return {
      removed: false,
      reason: 'error',
      message: error.message,
      volumeName
    };
  }
}

/**
 * Finds all orphaned Docker resources
 * @param {string[]} activeTenantSlugs - Array of tenant slugs with active deployments
 * @returns {Promise<Object>} Object containing arrays of orphaned containers, networks, and volumes
 */
async function findAllOrphans(activeTenantSlugs) {
  if (!Array.isArray(activeTenantSlugs)) {
    throw new Error('activeTenantSlugs must be an array');
  }

  const [containers, networks, volumes] = await Promise.all([
    findOrphanedContainers(activeTenantSlugs),
    findOrphanedNetworks(activeTenantSlugs),
    findOrphanedVolumes(activeTenantSlugs)
  ]);

  return {
    containers,
    networks,
    volumes,
    totalOrphans: containers.length + networks.length + volumes.length
  };
}

/**
 * Cleans up all orphaned Docker resources for tenants not in the active list
 * @param {string[]} activeTenantSlugs - Array of tenant slugs with active deployments
 * @param {Object} options - Cleanup options
 * @param {boolean} options.force - Force remove running containers and in-use volumes
 * @param {boolean} options.dryRun - If true, only report what would be removed
 * @param {boolean} options.removeVolumes - If true, also remove orphaned volumes (default: false for safety)
 * @returns {Promise<Object>} Summary of cleanup operation
 */
async function cleanupOrphans(activeTenantSlugs, options = {}) {
  if (!Array.isArray(activeTenantSlugs)) {
    throw new Error('activeTenantSlugs must be an array');
  }

  const { force = false, dryRun = false, removeVolumes = false } = options;

  // Find all orphaned resources
  const orphans = await findAllOrphans(activeTenantSlugs);

  const results = {
    dryRun,
    containers: {
      found: orphans.containers.length,
      removed: [],
      failed: []
    },
    networks: {
      found: orphans.networks.length,
      removed: [],
      failed: []
    },
    volumes: {
      found: orphans.volumes.length,
      removed: [],
      failed: [],
      skipped: !removeVolumes
    }
  };

  if (dryRun) {
    results.orphans = orphans;
    return results;
  }

  // Remove orphaned containers first (before networks)
  for (const container of orphans.containers) {
    const result = await removeOrphanedContainer(container.id, { force });
    if (result.removed) {
      results.containers.removed.push({
        id: container.id,
        names: container.names,
        tenantSlug: container.tenantSlug
      });
    } else {
      results.containers.failed.push({
        id: container.id,
        names: container.names,
        tenantSlug: container.tenantSlug,
        reason: result.reason,
        message: result.message
      });
    }
  }

  // Remove orphaned networks
  for (const network of orphans.networks) {
    const result = await removeOrphanedNetwork(network.id);
    if (result.removed) {
      results.networks.removed.push({
        id: network.id,
        name: network.name,
        tenantSlug: network.tenantSlug
      });
    } else {
      results.networks.failed.push({
        id: network.id,
        name: network.name,
        tenantSlug: network.tenantSlug,
        reason: result.reason,
        message: result.message
      });
    }
  }

  // Remove orphaned volumes only if explicitly requested
  if (removeVolumes) {
    for (const volume of orphans.volumes) {
      const result = await removeOrphanedVolume(volume.name, { force });
      if (result.removed) {
        results.volumes.removed.push({
          name: volume.name,
          tenantSlug: volume.tenantSlug
        });
      } else {
        results.volumes.failed.push({
          name: volume.name,
          tenantSlug: volume.tenantSlug,
          reason: result.reason,
          message: result.message
        });
      }
    }
  }

  results.summary = {
    containersRemoved: results.containers.removed.length,
    containersFailed: results.containers.failed.length,
    networksRemoved: results.networks.removed.length,
    networksFailed: results.networks.failed.length,
    volumesRemoved: results.volumes.removed.length,
    volumesFailed: results.volumes.failed.length,
    totalRemoved: results.containers.removed.length +
      results.networks.removed.length +
      results.volumes.removed.length
  };

  return results;
}

/**
 * Gets a summary of all managed Docker resources
 * @returns {Promise<Object>} Summary of managed resources
 */
async function getManagedResourcesSummary() {
  const [containers, networks, volumes] = await Promise.all([
    listManagedContainers(),
    listManagedNetworks(),
    listManagedVolumes()
  ]);

  // Group by tenant slug
  const tenantResources = new Map();

  for (const container of containers) {
    const slug = container.tenantSlug || 'unknown';
    if (!tenantResources.has(slug)) {
      tenantResources.set(slug, { containers: [], networks: [], volumes: [] });
    }
    tenantResources.get(slug).containers.push(container);
  }

  for (const network of networks) {
    const slug = network.tenantSlug || 'unknown';
    if (!tenantResources.has(slug)) {
      tenantResources.set(slug, { containers: [], networks: [], volumes: [] });
    }
    tenantResources.get(slug).networks.push(network);
  }

  for (const volume of volumes) {
    const slug = volume.tenantSlug || 'unknown';
    if (!tenantResources.has(slug)) {
      tenantResources.set(slug, { containers: [], networks: [], volumes: [] });
    }
    tenantResources.get(slug).volumes.push(volume);
  }

  return {
    totalContainers: containers.length,
    totalNetworks: networks.length,
    totalVolumes: volumes.length,
    tenantSlugs: Array.from(tenantResources.keys()),
    byTenant: Object.fromEntries(tenantResources)
  };
}

module.exports = {
  // Listing functions
  listManagedContainers,
  listManagedNetworks,
  listManagedVolumes,

  // Finding orphans
  findOrphanedContainers,
  findOrphanedNetworks,
  findOrphanedVolumes,
  findAllOrphans,

  // Removal functions
  removeOrphanedContainer,
  removeOrphanedNetwork,
  removeOrphanedVolume,

  // Main cleanup function
  cleanupOrphans,

  // Summary
  getManagedResourcesSummary
};
