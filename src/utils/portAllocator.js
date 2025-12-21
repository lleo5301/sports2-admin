/**
 * Port Allocator Utility
 * Provides port allocation with conflict detection for multi-tenant deployments
 * Mirrors the port calculation logic from provision-coach.sh
 */

// Default base ports matching provision-coach.sh
const DEFAULT_BASE_PORTS = {
  backend: 6000,
  frontend: 7000,
  database: 6432
};

// Port range limits
const MIN_PORT = 1024;
const MAX_PORT = 65535;

/**
 * Allocates the next available port starting from a base port
 * Skips any ports that are in the usedPorts array
 * @param {number} basePort - The starting port number
 * @param {number[]} [usedPorts=[]] - Array of ports already in use
 * @param {Object} [options={}] - Optional configuration
 * @param {number} [options.maxPort=65535] - Maximum port to allocate
 * @returns {number} The next available port
 * @throws {Error} If basePort is invalid or no ports are available
 */
function allocatePort(basePort, usedPorts = [], options = {}) {
  if (!Number.isInteger(basePort) || basePort < MIN_PORT || basePort > MAX_PORT) {
    throw new Error(`Base port must be an integer between ${MIN_PORT} and ${MAX_PORT}`);
  }

  if (!Array.isArray(usedPorts)) {
    throw new Error('Used ports must be an array');
  }

  const { maxPort = MAX_PORT } = options;
  const usedSet = new Set(usedPorts);

  // Start from basePort + 1 to find next available
  // (basePort itself is typically reserved for the first instance)
  let port = basePort + 1;

  while (port <= maxPort) {
    if (!usedSet.has(port)) {
      return port;
    }
    port++;
  }

  throw new Error(`No available ports in range ${basePort + 1} - ${maxPort}`);
}

/**
 * Calculates port offset based on the highest used port
 * Mirrors calculate_port_offset() from provision-coach.sh
 * @param {number[]} usedOffsets - Array of port offsets already in use
 * @returns {number} The next available offset (max_offset + 1)
 */
function calculatePortOffset(usedOffsets = []) {
  if (!Array.isArray(usedOffsets)) {
    throw new Error('Used offsets must be an array');
  }

  if (usedOffsets.length === 0) {
    return 1;
  }

  // Validate all offsets are non-negative integers
  for (const offset of usedOffsets) {
    if (!Number.isInteger(offset) || offset < 0) {
      throw new Error('All offsets must be non-negative integers');
    }
  }

  const maxOffset = Math.max(...usedOffsets);
  return maxOffset + 1;
}

/**
 * Allocates a complete set of ports for a tenant deployment
 * @param {number[]} [usedOffsets=[]] - Array of port offsets already in use
 * @param {Object} [basePorts=DEFAULT_BASE_PORTS] - Base port configuration
 * @returns {Object} Object containing allocated ports and offset
 */
function allocateTenantPorts(usedOffsets = [], basePorts = DEFAULT_BASE_PORTS) {
  const offset = calculatePortOffset(usedOffsets);

  return {
    offset,
    ports: {
      backend: basePorts.backend + offset,
      frontend: basePorts.frontend + offset,
      database: basePorts.database + offset
    }
  };
}

/**
 * Checks if a port is available (not in the used list)
 * @param {number} port - The port to check
 * @param {number[]} usedPorts - Array of ports already in use
 * @returns {boolean} True if the port is available
 */
function isPortAvailable(port, usedPorts = []) {
  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    return false;
  }

  if (!Array.isArray(usedPorts)) {
    throw new Error('Used ports must be an array');
  }

  return !usedPorts.includes(port);
}

/**
 * Validates a port number is within acceptable range
 * @param {number} port - The port to validate
 * @returns {Object} Validation result with isValid flag and any errors
 */
function validatePort(port) {
  const errors = [];

  if (!Number.isInteger(port)) {
    errors.push('Port must be an integer');
  } else {
    if (port < MIN_PORT) {
      errors.push(`Port must be at least ${MIN_PORT} (ports below are reserved)`);
    }
    if (port > MAX_PORT) {
      errors.push(`Port must be at most ${MAX_PORT}`);
    }
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * Finds all ports in use from a list of tenant configurations
 * @param {Object[]} tenants - Array of tenant objects with port configurations
 * @param {string} portField - The field name containing ports (e.g., 'config.ports')
 * @returns {number[]} Array of all used ports
 */
function extractUsedPorts(tenants, portField = 'config.ports') {
  if (!Array.isArray(tenants)) {
    throw new Error('Tenants must be an array');
  }

  const usedPorts = [];
  const fields = portField.split('.');

  for (const tenant of tenants) {
    let portConfig = tenant;

    // Navigate to nested field
    for (const field of fields) {
      if (portConfig && typeof portConfig === 'object') {
        portConfig = portConfig[field];
      } else {
        portConfig = null;
        break;
      }
    }

    // Extract port values if we found the port configuration
    if (portConfig && typeof portConfig === 'object') {
      for (const value of Object.values(portConfig)) {
        if (Number.isInteger(value) && value >= MIN_PORT && value <= MAX_PORT) {
          usedPorts.push(value);
        }
      }
    }
  }

  return usedPorts;
}

/**
 * Checks if a set of ports has any conflicts
 * @param {Object} ports - Object containing port numbers
 * @param {number[]} usedPorts - Array of ports already in use
 * @returns {Object} Result with hasConflicts flag and conflicting ports
 */
function detectConflicts(ports, usedPorts = []) {
  if (!ports || typeof ports !== 'object') {
    throw new Error('Ports must be an object');
  }

  if (!Array.isArray(usedPorts)) {
    throw new Error('Used ports must be an array');
  }

  const usedSet = new Set(usedPorts);
  const conflicts = [];

  for (const [name, port] of Object.entries(ports)) {
    if (Number.isInteger(port) && usedSet.has(port)) {
      conflicts.push({ name, port });
    }
  }

  return {
    hasConflicts: conflicts.length > 0,
    conflicts
  };
}

module.exports = {
  allocatePort,
  calculatePortOffset,
  allocateTenantPorts,
  isPortAvailable,
  validatePort,
  extractUsedPorts,
  detectConflicts,
  DEFAULT_BASE_PORTS,
  MIN_PORT,
  MAX_PORT
};
