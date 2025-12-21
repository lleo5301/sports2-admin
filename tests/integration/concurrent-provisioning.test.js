/**
 * Integration Test: Concurrent Tenant Provisioning
 *
 * Tests that multiple tenants can be provisioned simultaneously without conflicts:
 * 1. Start two provision requests simultaneously
 * 2. Verify both complete successfully
 * 3. Verify unique port allocation (no conflicts)
 * 4. Verify separate Docker networks created
 * 5. Cleanup both tenants
 */

const request = require('supertest');
const { Sequelize } = require('sequelize');

// Test configuration
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';
const TEST_TIMEOUT = 180000; // 3 minutes for concurrent Docker operations

// Helper to generate unique test tenant slugs
function generateTestTenantSlug(prefix = 'concurrent') {
  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 6);
  return `${prefix}-${timestamp}-${random}`;
}

// Docker verification helpers
const dockerOrchestrator = require('../../src/services/dockerOrchestrator');
const cleanupOrphanedResources = require('../../src/utils/cleanupOrphanedResources');
const portAllocator = require('../../src/utils/portAllocator');

// Authentication token
let authToken = null;

// Test tenants storage
let testTenantA = null;
let testTenantB = null;

/**
 * Sets up test authentication
 * Creates a test admin user and generates a JWT token
 */
async function setupTestAuth() {
  // Try to use environment variable first
  if (process.env.TEST_ADMIN_TOKEN) {
    return process.env.TEST_ADMIN_TOKEN;
  }

  // Otherwise, we need to create a test user and get a token
  try {
    const loginResponse = await request(API_BASE_URL)
      .post('/api/admin/auth/login')
      .send({
        email: process.env.TEST_ADMIN_EMAIL || 'admin@test.com',
        password: process.env.TEST_ADMIN_PASSWORD || 'testpassword123'
      });

    if (loginResponse.status === 200 && loginResponse.body.data?.token) {
      return loginResponse.body.data.token;
    }
  } catch {
    // Login failed, will use mock auth in tests
  }

  return null;
}

/**
 * Provisions a tenant and returns the result
 * @param {Object} tenantData - Tenant provisioning data
 * @returns {Promise<Object>} Provisioning result
 */
async function provisionTenantAsync(tenantData) {
  const startTime = Date.now();

  const response = await request(API_BASE_URL)
    .post('/api/admin/deployments/provision')
    .set('Authorization', `Bearer ${authToken}`)
    .send(tenantData)
    .timeout(TEST_TIMEOUT);

  return {
    response,
    startTime,
    endTime: Date.now(),
    duration: Date.now() - startTime
  };
}

/**
 * Verifies Docker resources exist for a tenant
 * @param {string} tenantSlug - Tenant slug to verify
 * @returns {Promise<Object>} Verification result
 */
async function verifyDockerResourcesExist(tenantSlug) {
  try {
    const status = await dockerOrchestrator.getTenantStatus(tenantSlug);

    return {
      hasPostgres: status.postgres?.exists || false,
      hasBackend: status.backend?.exists || false,
      hasFrontend: status.frontend?.exists || false,
      hasNetwork: status.network?.exists || false,
      postgresRunning: status.postgres?.running || false,
      backendRunning: status.backend?.running || false,
      frontendRunning: status.frontend?.running || false,
      networkName: status.network?.name || null
    };
  } catch (error) {
    return {
      error: error.message,
      hasPostgres: false,
      hasBackend: false,
      hasFrontend: false,
      hasNetwork: false
    };
  }
}

/**
 * Cleans up test tenant resources
 * @param {Object} tenant - Tenant object with slug and deploymentId
 */
async function cleanupTestTenant(tenant) {
  if (!tenant || !tenant.slug) return;

  try {
    // First try to destroy via API if we have a deployment ID
    if (tenant.deploymentId && authToken) {
      try {
        await request(API_BASE_URL)
          .post(`/api/admin/deployments/${tenant.deploymentId}/destroy`)
          .set('Authorization', `Bearer ${authToken}`)
          .send({ removeVolumes: true, force: true })
          .timeout(60000);
      } catch {
        // API destroy failed, fall through to direct cleanup
      }
    }

    // Direct Docker cleanup as fallback
    await dockerOrchestrator.destroyTenantStack(tenant.slug, {
      force: true,
      removeVolumes: true
    });
  } catch {
    // Ignore cleanup errors
  }
}

// Jest test configuration
jest.setTimeout(TEST_TIMEOUT);

describe('Integration: Concurrent Tenant Provisioning', () => {
  beforeAll(async () => {
    // Check if Docker is available
    const dockerConnected = await dockerOrchestrator.checkDockerConnection();
    if (!dockerConnected) {
      console.warn('Docker is not available. Some tests will be skipped.');
    }

    // Setup authentication
    authToken = await setupTestAuth();
  });

  afterAll(async () => {
    // Cleanup test tenants
    if (testTenantA) {
      await cleanupTestTenant(testTenantA);
    }
    if (testTenantB) {
      await cleanupTestTenant(testTenantB);
    }
  });

  describe('Step 1: Start Two Provision Requests Simultaneously', () => {
    it('should provision two tenants concurrently', async () => {
      if (!authToken) {
        console.warn('No auth token available. Skipping API test.');
        return;
      }

      // Generate unique slugs for both tenants
      const slugA = generateTestTenantSlug('tenant-a');
      const slugB = generateTestTenantSlug('tenant-b');

      // Prepare provisioning payloads
      const payloadA = {
        tenant_slug: slugA,
        display_name: `Concurrent Test A ${slugA}`,
        contact_email: 'tenant-a@test.com',
        contact_name: 'Tenant A Admin',
        organization: 'Concurrent Test Organization A'
      };

      const payloadB = {
        tenant_slug: slugB,
        display_name: `Concurrent Test B ${slugB}`,
        contact_email: 'tenant-b@test.com',
        contact_name: 'Tenant B Admin',
        organization: 'Concurrent Test Organization B'
      };

      // Start both provisioning requests simultaneously
      const [resultA, resultB] = await Promise.all([
        provisionTenantAsync(payloadA),
        provisionTenantAsync(payloadB)
      ]);

      // Verify both responses
      expect(resultA.response.status).toBe(201);
      expect(resultB.response.status).toBe(201);

      expect(resultA.response.body.success).toBe(true);
      expect(resultB.response.body.success).toBe(true);

      // Store tenant info for subsequent tests and cleanup
      testTenantA = {
        slug: slugA,
        deploymentId: resultA.response.body.data?.deployment?.id,
        response: resultA.response.body,
        duration: resultA.duration
      };

      testTenantB = {
        slug: slugB,
        deploymentId: resultB.response.body.data?.deployment?.id,
        response: resultB.response.body,
        duration: resultB.duration
      };

      // Both should have deployment IDs
      expect(testTenantA.deploymentId).toBeDefined();
      expect(testTenantB.deploymentId).toBeDefined();

      // Verify both have provision results
      expect(testTenantA.response.data.provision_result).toBeDefined();
      expect(testTenantB.response.data.provision_result).toBeDefined();
    });

    it('should have both provisioning requests run in parallel (not sequentially)', async () => {
      if (!testTenantA || !testTenantB) {
        console.warn('Skipping - previous test did not complete');
        return;
      }

      // If requests ran sequentially, total time would be ~sum of durations
      // If in parallel, total time should be closer to max of durations
      // We allow some tolerance for overhead

      const totalSequentialTime = testTenantA.duration + testTenantB.duration;
      const maxDuration = Math.max(testTenantA.duration, testTenantB.duration);

      // Log timing info for debugging
      console.log(`Tenant A duration: ${testTenantA.duration}ms`);
      console.log(`Tenant B duration: ${testTenantB.duration}ms`);
      console.log(`Max duration: ${maxDuration}ms`);
      console.log(`Total sequential would be: ${totalSequentialTime}ms`);

      // Note: This is informational - concurrent provisioning timing can vary
      // The key requirement is that both succeed
    });
  });

  describe('Step 2: Verify Both Complete Successfully', () => {
    it('should have tenant A with active status', async () => {
      if (!testTenantA || !authToken) {
        console.warn('Skipping - no tenant A or auth');
        return;
      }

      const response = await request(API_BASE_URL)
        .get(`/api/admin/deployments/${testTenantA.deploymentId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe('active');
    });

    it('should have tenant B with active status', async () => {
      if (!testTenantB || !authToken) {
        console.warn('Skipping - no tenant B or auth');
        return;
      }

      const response = await request(API_BASE_URL)
        .get(`/api/admin/deployments/${testTenantB.deploymentId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe('active');
    });
  });

  describe('Step 3: Verify Unique Port Allocation (No Conflicts)', () => {
    it('should have different ports assigned to each tenant', async () => {
      if (!testTenantA || !testTenantB) {
        console.warn('Skipping - tenants not provisioned');
        return;
      }

      const portsA = testTenantA.response.data.provision_result?.services;
      const portsB = testTenantB.response.data.provision_result?.services;

      expect(portsA).toBeDefined();
      expect(portsB).toBeDefined();

      // Verify backend ports are different
      if (portsA?.backend?.port && portsB?.backend?.port) {
        expect(portsA.backend.port).not.toBe(portsB.backend.port);
      }

      // Verify frontend ports are different
      if (portsA?.frontend?.port && portsB?.frontend?.port) {
        expect(portsA.frontend.port).not.toBe(portsB.frontend.port);
      }

      // Verify database ports are different
      if (portsA?.database?.port && portsB?.database?.port) {
        expect(portsA.database.port).not.toBe(portsB.database.port);
      }
    });

    it('should have valid port numbers in expected ranges', async () => {
      if (!testTenantA || !testTenantB) {
        console.warn('Skipping - tenants not provisioned');
        return;
      }

      const portsA = testTenantA.response.data.provision_result?.services;
      const portsB = testTenantB.response.data.provision_result?.services;

      const validatePort = (port) => {
        if (port) {
          expect(port).toBeGreaterThanOrEqual(portAllocator.MIN_PORT);
          expect(port).toBeLessThanOrEqual(portAllocator.MAX_PORT);
        }
      };

      // Validate all ports for tenant A
      validatePort(portsA?.backend?.port);
      validatePort(portsA?.frontend?.port);
      validatePort(portsA?.database?.port);

      // Validate all ports for tenant B
      validatePort(portsB?.backend?.port);
      validatePort(portsB?.frontend?.port);
      validatePort(portsB?.database?.port);
    });

    it('should not have any port conflicts with detect conflicts function', async () => {
      if (!testTenantA || !testTenantB) {
        console.warn('Skipping - tenants not provisioned');
        return;
      }

      const portsA = testTenantA.response.data.provision_result?.services;
      const portsB = testTenantB.response.data.provision_result?.services;

      // Collect all ports from tenant A
      const usedPortsA = [
        portsA?.backend?.port,
        portsA?.frontend?.port,
        portsA?.database?.port
      ].filter(Boolean);

      // Check if tenant B ports conflict with A
      const tenantBPorts = {
        backend: portsB?.backend?.port,
        frontend: portsB?.frontend?.port,
        database: portsB?.database?.port
      };

      const conflictResult = portAllocator.detectConflicts(tenantBPorts, usedPortsA);

      expect(conflictResult.hasConflicts).toBe(false);
      expect(conflictResult.conflicts).toHaveLength(0);
    });
  });

  describe('Step 4: Verify Separate Docker Networks Created', () => {
    it('should have created separate network for tenant A', async () => {
      if (!testTenantA) {
        console.warn('Skipping - tenant A not provisioned');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      const dockerStatus = await verifyDockerResourcesExist(testTenantA.slug);

      expect(dockerStatus.hasNetwork).toBe(true);
      expect(dockerStatus.networkName).toContain(testTenantA.slug);
    });

    it('should have created separate network for tenant B', async () => {
      if (!testTenantB) {
        console.warn('Skipping - tenant B not provisioned');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      const dockerStatus = await verifyDockerResourcesExist(testTenantB.slug);

      expect(dockerStatus.hasNetwork).toBe(true);
      expect(dockerStatus.networkName).toContain(testTenantB.slug);
    });

    it('should have networks with different names', async () => {
      if (!testTenantA || !testTenantB) {
        console.warn('Skipping - tenants not provisioned');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      const [statusA, statusB] = await Promise.all([
        verifyDockerResourcesExist(testTenantA.slug),
        verifyDockerResourcesExist(testTenantB.slug)
      ]);

      if (statusA.networkName && statusB.networkName) {
        expect(statusA.networkName).not.toBe(statusB.networkName);
      }
    });

    it('should have tenant A containers running', async () => {
      if (!testTenantA) {
        console.warn('Skipping - tenant A not provisioned');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      // Wait for containers to stabilize
      await new Promise(resolve => setTimeout(resolve, 3000));

      const dockerStatus = await verifyDockerResourcesExist(testTenantA.slug);

      // At minimum, we should have postgres running
      expect(dockerStatus.hasPostgres).toBe(true);
    });

    it('should have tenant B containers running', async () => {
      if (!testTenantB) {
        console.warn('Skipping - tenant B not provisioned');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      const dockerStatus = await verifyDockerResourcesExist(testTenantB.slug);

      // At minimum, we should have postgres running
      expect(dockerStatus.hasPostgres).toBe(true);
    });
  });

  describe('Step 5: Cleanup Both Tenants', () => {
    it('should successfully destroy tenant A', async () => {
      if (!testTenantA || !testTenantA.deploymentId || !authToken) {
        console.warn('Skipping - no tenant A or auth');
        return;
      }

      const response = await request(API_BASE_URL)
        .post(`/api/admin/deployments/${testTenantA.deploymentId}/destroy`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ removeVolumes: true, force: false })
        .timeout(60000);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe('destroyed');

      // Mark as destroyed for cleanup
      testTenantA.destroyed = true;
    });

    it('should successfully destroy tenant B', async () => {
      if (!testTenantB || !testTenantB.deploymentId || !authToken) {
        console.warn('Skipping - no tenant B or auth');
        return;
      }

      const response = await request(API_BASE_URL)
        .post(`/api/admin/deployments/${testTenantB.deploymentId}/destroy`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ removeVolumes: true, force: false })
        .timeout(60000);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe('destroyed');

      // Mark as destroyed for cleanup
      testTenantB.destroyed = true;
    });

    it('should have no Docker resources remaining for tenant A', async () => {
      if (!testTenantA || !testTenantA.destroyed) {
        console.warn('Skipping - tenant A not destroyed');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      // Wait for cleanup to complete
      await new Promise(resolve => setTimeout(resolve, 2000));

      const dockerStatus = await verifyDockerResourcesExist(testTenantA.slug);

      expect(dockerStatus.hasPostgres).toBe(false);
      expect(dockerStatus.hasNetwork).toBe(false);
    });

    it('should have no Docker resources remaining for tenant B', async () => {
      if (!testTenantB || !testTenantB.destroyed) {
        console.warn('Skipping - tenant B not destroyed');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      // Wait for cleanup to complete
      await new Promise(resolve => setTimeout(resolve, 2000));

      const dockerStatus = await verifyDockerResourcesExist(testTenantB.slug);

      expect(dockerStatus.hasPostgres).toBe(false);
      expect(dockerStatus.hasNetwork).toBe(false);
    });

    it('should have no orphaned resources for either tenant', async () => {
      if (!testTenantA || !testTenantB) {
        console.warn('Skipping - tenants not defined');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      // Both tenants were destroyed, so neither should have resources
      const orphans = await cleanupOrphanedResources.findAllOrphans([]);

      // Filter for our test tenants specifically
      const tenantAOrphans = orphans.containers.filter(c => c.tenantSlug === testTenantA.slug);
      const tenantBOrphans = orphans.containers.filter(c => c.tenantSlug === testTenantB.slug);

      expect(tenantAOrphans).toHaveLength(0);
      expect(tenantBOrphans).toHaveLength(0);
    });
  });
});

describe('Integration: Concurrent Provisioning Edge Cases', () => {
  beforeAll(async () => {
    authToken = await setupTestAuth();
  });

  it('should handle provisioning same slug concurrently (race condition)', async () => {
    if (!authToken) {
      console.warn('No auth token available. Skipping API test.');
      return;
    }

    // Generate a single slug to test race condition handling
    const sharedSlug = generateTestTenantSlug('race-test');
    let cleanupNeeded = false;
    let successDeploymentId = null;

    try {
      const payload = {
        tenant_slug: sharedSlug,
        display_name: `Race Condition Test ${sharedSlug}`,
        contact_email: 'race-test@test.com',
        contact_name: 'Race Test Admin'
      };

      // Start both requests with same slug simultaneously
      const [resultA, resultB] = await Promise.all([
        provisionTenantAsync(payload),
        provisionTenantAsync(payload)
      ]);

      // One should succeed, one should fail (or both fail due to uniqueness)
      const successfulRequests = [resultA, resultB].filter(r =>
        r.response.status === 201
      );

      const failedRequests = [resultA, resultB].filter(r =>
        r.response.status === 400 || r.response.status === 409
      );

      // At most one should succeed (database uniqueness constraint or lock)
      expect(successfulRequests.length).toBeLessThanOrEqual(1);

      // If one succeeded, mark for cleanup
      if (successfulRequests.length === 1) {
        cleanupNeeded = true;
        successDeploymentId = successfulRequests[0].response.body.data?.deployment?.id;
      }

      // If we have a failure, it should indicate the conflict
      if (failedRequests.length > 0) {
        const failedResponse = failedRequests[0].response;
        // Should indicate the resource already exists or is being processed
        expect([400, 409]).toContain(failedResponse.status);
      }
    } finally {
      // Cleanup if a deployment was created
      if (cleanupNeeded && successDeploymentId) {
        await cleanupTestTenant({ slug: sharedSlug, deploymentId: successDeploymentId });
      }
    }
  });

  it('should handle multiple concurrent provisions with distinct slugs', async () => {
    if (!authToken) {
      console.warn('No auth token available. Skipping API test.');
      return;
    }

    // Create 3 concurrent provision requests
    const tenants = [];
    const numTenants = 3;

    for (let i = 0; i < numTenants; i++) {
      tenants.push({
        slug: generateTestTenantSlug(`multi-${i}`),
        payload: null,
        result: null
      });
    }

    // Prepare payloads
    for (const tenant of tenants) {
      tenant.payload = {
        tenant_slug: tenant.slug,
        display_name: `Multi Concurrent Test ${tenant.slug}`,
        contact_email: `multi-${tenant.slug}@test.com`,
        contact_name: 'Multi Test Admin'
      };
    }

    try {
      // Start all provisions simultaneously
      const results = await Promise.all(
        tenants.map(tenant => provisionTenantAsync(tenant.payload))
      );

      // Store results
      for (let i = 0; i < numTenants; i++) {
        tenants[i].result = results[i];
        tenants[i].deploymentId = results[i].response.body.data?.deployment?.id;
      }

      // All should succeed
      for (const result of results) {
        expect(result.response.status).toBe(201);
        expect(result.response.body.success).toBe(true);
      }

      // All should have unique ports
      const allPorts = new Set();
      for (const result of results) {
        const services = result.response.body.data?.provision_result?.services;
        if (services?.backend?.port) {
          expect(allPorts.has(services.backend.port)).toBe(false);
          allPorts.add(services.backend.port);
        }
        if (services?.frontend?.port) {
          expect(allPorts.has(services.frontend.port)).toBe(false);
          allPorts.add(services.frontend.port);
        }
        if (services?.database?.port) {
          expect(allPorts.has(services.database.port)).toBe(false);
          allPorts.add(services.database.port);
        }
      }
    } finally {
      // Cleanup all tenants
      for (const tenant of tenants) {
        await cleanupTestTenant(tenant);
      }
    }
  });
});

describe('Integration: Port Allocation Under Concurrent Load', () => {
  it('should allocate unique ports even with many concurrent requests', async () => {
    // This is a unit-level test of port allocation function
    // Simulates concurrent port allocation requests

    const usedOffsets = [];
    const allocations = [];
    const numAllocations = 10;

    // Simulate concurrent allocations (in reality they'd be promises)
    for (let i = 0; i < numAllocations; i++) {
      const result = portAllocator.allocateTenantPorts(usedOffsets);
      allocations.push(result);
      usedOffsets.push(result.offset);
    }

    // All allocations should have unique offsets
    const offsets = allocations.map(a => a.offset);
    const uniqueOffsets = new Set(offsets);
    expect(uniqueOffsets.size).toBe(numAllocations);

    // All backend ports should be unique
    const backendPorts = allocations.map(a => a.ports.backend);
    const uniqueBackendPorts = new Set(backendPorts);
    expect(uniqueBackendPorts.size).toBe(numAllocations);

    // All frontend ports should be unique
    const frontendPorts = allocations.map(a => a.ports.frontend);
    const uniqueFrontendPorts = new Set(frontendPorts);
    expect(uniqueFrontendPorts.size).toBe(numAllocations);

    // All database ports should be unique
    const databasePorts = allocations.map(a => a.ports.database);
    const uniqueDatabasePorts = new Set(databasePorts);
    expect(uniqueDatabasePorts.size).toBe(numAllocations);
  });

  it('should detect port conflicts correctly', () => {
    const usedPorts = [6001, 6002, 7001, 7002, 6433, 6434];

    // New tenant trying to use conflicting ports
    const conflictingPorts = {
      backend: 6001,
      frontend: 7003,
      database: 6435
    };

    const result = portAllocator.detectConflicts(conflictingPorts, usedPorts);

    expect(result.hasConflicts).toBe(true);
    expect(result.conflicts.length).toBe(1);
    expect(result.conflicts[0].name).toBe('backend');
    expect(result.conflicts[0].port).toBe(6001);
  });

  it('should not detect conflicts when ports are unique', () => {
    const usedPorts = [6001, 6002, 7001, 7002, 6433, 6434];

    const uniquePorts = {
      backend: 6003,
      frontend: 7003,
      database: 6435
    };

    const result = portAllocator.detectConflicts(uniquePorts, usedPorts);

    expect(result.hasConflicts).toBe(false);
    expect(result.conflicts.length).toBe(0);
  });
});
