/**
 * End-to-End Test: Full Tenant Lifecycle
 *
 * Tests the complete lifecycle of tenant deployments:
 * 1. POST /api/admin/deployments/provision - Create tenant
 * 2. Verify Docker containers created (backend, frontend, postgres)
 * 3. GET /api/admin/deployments/:id/health - Verify all services healthy
 * 4. POST /api/admin/deployments/:id/update - Trigger update
 * 5. POST /api/admin/deployments/:id/destroy - Cleanup tenant
 * 6. Verify no orphaned Docker resources remain
 */

const request = require('supertest');
const { Sequelize } = require('sequelize');

// Test configuration
const TEST_TENANT_SLUG = `e2e-test-${Date.now()}`;
const TEST_CONTACT_EMAIL = 'e2e-test@example.com';
const TEST_CONTACT_NAME = 'E2E Test User';
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';
const TEST_TIMEOUT = 120000; // 2 minutes for Docker operations

// Helper to generate unique test tenant slugs
function generateTestTenantSlug() {
  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 8);
  return `e2e-${timestamp}-${random}`;
}

// Mock admin token for testing (in production, this would be a real JWT)
// For E2E tests, we either need a test admin user or bypass auth
let authToken = null;
let testDeploymentId = null;
let testTenantSlug = null;

// Docker verification helpers
const dockerOrchestrator = require('../../src/services/dockerOrchestrator');
const cleanupOrphanedResources = require('../../src/utils/cleanupOrphanedResources');

// Database connection for test setup/teardown
let sequelize = null;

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
  // This requires the admin-dashboard to be running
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
 * Verifies Docker resources exist for a tenant
 * @param {string} tenantSlug - Tenant slug to verify
 * @returns {Promise<Object>} Verification result
 */
async function verifyDockerResourcesExist(tenantSlug) {
  const status = await dockerOrchestrator.getTenantStatus(tenantSlug);

  return {
    hasPostgres: status.postgres?.exists || false,
    hasBackend: status.backend?.exists || false,
    hasFrontend: status.frontend?.exists || false,
    hasNetwork: status.network?.exists || false,
    hasVolumes: {
      postgres: status.volumes?.postgres?.exists || false,
      uploads: status.volumes?.uploads?.exists || false
    },
    postgresRunning: status.postgres?.running || false,
    backendRunning: status.backend?.running || false,
    frontendRunning: status.frontend?.running || false
  };
}

/**
 * Verifies no Docker resources exist for a tenant (after destroy)
 * @param {string} tenantSlug - Tenant slug to verify
 * @returns {Promise<Object>} Verification result
 */
async function verifyDockerResourcesRemoved(tenantSlug) {
  const status = await dockerOrchestrator.getTenantStatus(tenantSlug);

  const noContainers = !status.postgres?.exists &&
                       !status.backend?.exists &&
                       !status.frontend?.exists;
  const noNetwork = !status.network?.exists;
  const noVolumes = !status.volumes?.postgres?.exists &&
                    !status.volumes?.uploads?.exists;

  return {
    noContainers,
    noNetwork,
    noVolumes,
    allResourcesRemoved: noContainers && noNetwork && noVolumes,
    details: status
  };
}

/**
 * Checks for orphaned resources related to a tenant
 * @param {string} tenantSlug - Tenant slug to check
 * @returns {Promise<Object>} Orphan check result
 */
async function checkForOrphanedResources(tenantSlug) {
  // Get list of active tenant slugs (excluding the test tenant)
  const activeSlubs = []; // Empty means test tenant should be considered orphaned if resources exist

  const orphans = await cleanupOrphanedResources.findAllOrphans(activeSlubs);

  const tenantOrphans = {
    containers: orphans.containers.filter(c => c.tenantSlug === tenantSlug),
    networks: orphans.networks.filter(n => n.tenantSlug === tenantSlug),
    volumes: orphans.volumes.filter(v => v.tenantSlug === tenantSlug)
  };

  return {
    hasOrphanedContainers: tenantOrphans.containers.length > 0,
    hasOrphanedNetworks: tenantOrphans.networks.length > 0,
    hasOrphanedVolumes: tenantOrphans.volumes.length > 0,
    hasAnyOrphans: tenantOrphans.containers.length > 0 ||
                   tenantOrphans.networks.length > 0 ||
                   tenantOrphans.volumes.length > 0,
    orphans: tenantOrphans
  };
}

/**
 * Cleans up test tenant resources (for test teardown)
 * @param {string} tenantSlug - Tenant slug to cleanup
 */
async function cleanupTestTenant(tenantSlug) {
  if (!tenantSlug) return;

  try {
    await dockerOrchestrator.destroyTenantStack(tenantSlug, {
      force: true,
      removeVolumes: true
    });
  } catch {
    // Ignore cleanup errors
  }
}

// Jest test configuration
jest.setTimeout(TEST_TIMEOUT);

describe('E2E: Full Tenant Lifecycle', () => {
  beforeAll(async () => {
    // Check if Docker is available
    const dockerConnected = await dockerOrchestrator.checkDockerConnection();
    if (!dockerConnected) {
      console.warn('Docker is not available. Skipping Docker verification tests.');
    }

    // Setup authentication
    authToken = await setupTestAuth();
    testTenantSlug = generateTestTenantSlug();
  });

  afterAll(async () => {
    // Cleanup any test resources
    if (testTenantSlug) {
      await cleanupTestTenant(testTenantSlug);
    }

    // Close database connection if open
    if (sequelize) {
      await sequelize.close();
    }
  });

  describe('Step 1: Provision Tenant', () => {
    it('should provision a new tenant deployment', async () => {
      // Skip if no auth token
      if (!authToken) {
        console.warn('No auth token available. Skipping API test.');
        return;
      }

      const provisionPayload = {
        tenant_slug: testTenantSlug,
        display_name: `E2E Test Tenant ${testTenantSlug}`,
        contact_email: TEST_CONTACT_EMAIL,
        contact_name: TEST_CONTACT_NAME,
        organization: 'E2E Test Organization'
      };

      const response = await request(API_BASE_URL)
        .post('/api/admin/deployments/provision')
        .set('Authorization', `Bearer ${authToken}`)
        .send(provisionPayload)
        .timeout(TEST_TIMEOUT);

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toBeDefined();
      expect(response.body.data.deployment).toBeDefined();
      expect(response.body.data.provision_result).toBeDefined();

      // Store deployment ID for subsequent tests
      testDeploymentId = response.body.data.deployment.id;

      // Verify provision result structure
      const provisionResult = response.body.data.provision_result;
      expect(provisionResult.tenant_slug).toBe(testTenantSlug);
      expect(provisionResult.status).toBe('active');
      expect(provisionResult.services).toBeDefined();
      expect(provisionResult.provisioned_at).toBeDefined();
    });

    it('should return 400 for duplicate tenant slug', async () => {
      if (!authToken || !testDeploymentId) {
        console.warn('Skipping - no auth or deployment ID');
        return;
      }

      const duplicatePayload = {
        tenant_slug: testTenantSlug,
        contact_email: 'duplicate@example.com',
        contact_name: 'Duplicate Test'
      };

      const response = await request(API_BASE_URL)
        .post('/api/admin/deployments/provision')
        .set('Authorization', `Bearer ${authToken}`)
        .send(duplicatePayload);

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('already exists');
    });
  });

  describe('Step 2: Verify Docker Containers Created', () => {
    it('should have created Docker containers for the tenant', async () => {
      if (!testTenantSlug || !testDeploymentId) {
        console.warn('Skipping - no tenant slug or deployment ID');
        return;
      }

      // Check Docker connection first
      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping container verification');
        return;
      }

      // Allow time for containers to start
      await new Promise(resolve => setTimeout(resolve, 5000));

      const dockerStatus = await verifyDockerResourcesExist(testTenantSlug);

      // Verify PostgreSQL container exists
      expect(dockerStatus.hasPostgres).toBe(true);

      // Verify network exists
      expect(dockerStatus.hasNetwork).toBe(true);

      // Verify volumes exist
      expect(dockerStatus.hasVolumes.postgres).toBe(true);
    });

    it('should have PostgreSQL container running', async () => {
      if (!testTenantSlug || !testDeploymentId) {
        console.warn('Skipping - no tenant slug or deployment ID');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      const dockerStatus = await verifyDockerResourcesExist(testTenantSlug);
      expect(dockerStatus.postgresRunning).toBe(true);
    });
  });

  describe('Step 3: Health Check', () => {
    it('should return healthy status for provisioned deployment', async () => {
      if (!authToken || !testDeploymentId) {
        console.warn('Skipping - no auth or deployment ID');
        return;
      }

      // Wait for services to be ready
      await new Promise(resolve => setTimeout(resolve, 5000));

      const response = await request(API_BASE_URL)
        .get(`/api/admin/deployments/${testDeploymentId}/health`)
        .set('Authorization', `Bearer ${authToken}`)
        .timeout(TEST_TIMEOUT);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toBeDefined();
      expect(response.body.data.deployment_id).toBe(testDeploymentId);

      // Health status should be present
      expect(response.body.data.health_status).toBeDefined();
      expect(response.body.data.overall_status).toBeDefined();
    });

    it('should have service health details', async () => {
      if (!authToken || !testDeploymentId) {
        console.warn('Skipping - no auth or deployment ID');
        return;
      }

      const response = await request(API_BASE_URL)
        .get(`/api/admin/deployments/${testDeploymentId}/health?includeStats=true`)
        .set('Authorization', `Bearer ${authToken}`)
        .timeout(TEST_TIMEOUT);

      expect(response.status).toBe(200);
      expect(response.body.data.details).toBeDefined();
      expect(response.body.data.details.services).toBeDefined();
    });
  });

  describe('Step 4: Update Tenant', () => {
    it('should successfully update/restart the tenant deployment', async () => {
      if (!authToken || !testDeploymentId) {
        console.warn('Skipping - no auth or deployment ID');
        return;
      }

      const updatePayload = {
        restartServices: true,
        runMigrations: false
      };

      const response = await request(API_BASE_URL)
        .post(`/api/admin/deployments/${testDeploymentId}/update`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(updatePayload)
        .timeout(TEST_TIMEOUT);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toBeDefined();
      expect(response.body.data.status).toBe('active');
      expect(response.body.data.updated_at).toBeDefined();
    });

    it('should reject update for non-existent deployment', async () => {
      if (!authToken) {
        console.warn('Skipping - no auth');
        return;
      }

      const response = await request(API_BASE_URL)
        .post('/api/admin/deployments/99999999-9999-9999-9999-999999999999/update')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ restartServices: true });

      expect(response.status).toBe(404);
      expect(response.body.success).toBe(false);
    });
  });

  describe('Step 5: Destroy Tenant', () => {
    it('should successfully destroy the tenant deployment', async () => {
      if (!authToken || !testDeploymentId) {
        console.warn('Skipping - no auth or deployment ID');
        return;
      }

      const destroyPayload = {
        removeVolumes: true,
        force: false
      };

      const response = await request(API_BASE_URL)
        .post(`/api/admin/deployments/${testDeploymentId}/destroy`)
        .set('Authorization', `Bearer ${authToken}`)
        .send(destroyPayload)
        .timeout(TEST_TIMEOUT);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data).toBeDefined();
      expect(response.body.data.status).toBe('destroyed');
      expect(response.body.data.destroyed_at).toBeDefined();

      // Verify resources were removed
      if (response.body.data.resources_removed) {
        const resources = response.body.data.resources_removed;
        expect(resources.containers).toBeDefined();
        expect(resources.network).toBeDefined();
        if (destroyPayload.removeVolumes) {
          expect(resources.volumes).toBeDefined();
        }
      }
    });

    it('should reject destroy for already destroyed deployment', async () => {
      if (!authToken || !testDeploymentId) {
        console.warn('Skipping - no auth or deployment ID');
        return;
      }

      const response = await request(API_BASE_URL)
        .post(`/api/admin/deployments/${testDeploymentId}/destroy`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ removeVolumes: true });

      // Should return 400 since deployment is already destroyed
      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toContain('cannot be destroyed');
    });
  });

  describe('Step 6: Verify No Orphaned Resources', () => {
    it('should have no Docker containers remaining for the tenant', async () => {
      if (!testTenantSlug) {
        console.warn('Skipping - no tenant slug');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      // Wait for cleanup to complete
      await new Promise(resolve => setTimeout(resolve, 3000));

      const verification = await verifyDockerResourcesRemoved(testTenantSlug);

      expect(verification.noContainers).toBe(true);
    });

    it('should have no Docker network remaining for the tenant', async () => {
      if (!testTenantSlug) {
        console.warn('Skipping - no tenant slug');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      const verification = await verifyDockerResourcesRemoved(testTenantSlug);

      expect(verification.noNetwork).toBe(true);
    });

    it('should have no Docker volumes remaining for the tenant', async () => {
      if (!testTenantSlug) {
        console.warn('Skipping - no tenant slug');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      const verification = await verifyDockerResourcesRemoved(testTenantSlug);

      expect(verification.noVolumes).toBe(true);
    });

    it('should have no orphaned resources for the tenant', async () => {
      if (!testTenantSlug) {
        console.warn('Skipping - no tenant slug');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      const orphanCheck = await checkForOrphanedResources(testTenantSlug);

      expect(orphanCheck.hasOrphanedContainers).toBe(false);
      expect(orphanCheck.hasOrphanedNetworks).toBe(false);
      expect(orphanCheck.hasOrphanedVolumes).toBe(false);
      expect(orphanCheck.hasAnyOrphans).toBe(false);
    });
  });
});

describe('E2E: Provisioning Validation', () => {
  beforeAll(async () => {
    authToken = await setupTestAuth();
  });

  it('should reject invalid tenant_slug format', async () => {
    if (!authToken) {
      console.warn('Skipping - no auth');
      return;
    }

    const invalidPayloads = [
      { tenant_slug: 'Invalid-Caps', contact_email: 'test@test.com', contact_name: 'Test' },
      { tenant_slug: 'has spaces', contact_email: 'test@test.com', contact_name: 'Test' },
      { tenant_slug: 'ab', contact_email: 'test@test.com', contact_name: 'Test' }, // Too short
      { tenant_slug: 'special!chars', contact_email: 'test@test.com', contact_name: 'Test' }
    ];

    for (const payload of invalidPayloads) {
      const response = await request(API_BASE_URL)
        .post('/api/admin/deployments/provision')
        .set('Authorization', `Bearer ${authToken}`)
        .send(payload);

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    }
  });

  it('should reject missing required fields', async () => {
    if (!authToken) {
      console.warn('Skipping - no auth');
      return;
    }

    const incompletePayload = {
      tenant_slug: 'valid-slug'
      // Missing contact_email and contact_name
    };

    const response = await request(API_BASE_URL)
      .post('/api/admin/deployments/provision')
      .set('Authorization', `Bearer ${authToken}`)
      .send(incompletePayload);

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.details).toBeDefined();
  });

  it('should reject invalid email format', async () => {
    if (!authToken) {
      console.warn('Skipping - no auth');
      return;
    }

    const response = await request(API_BASE_URL)
      .post('/api/admin/deployments/provision')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        tenant_slug: 'valid-slug',
        contact_email: 'not-an-email',
        contact_name: 'Test User'
      });

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
  });
});

describe('E2E: API Authentication', () => {
  it('should return 401 for provision without auth token', async () => {
    const response = await request(API_BASE_URL)
      .post('/api/admin/deployments/provision')
      .send({
        tenant_slug: 'test-no-auth',
        contact_email: 'test@test.com',
        contact_name: 'Test'
      });

    expect(response.status).toBe(401);
  });

  it('should return 401 for health check without auth token', async () => {
    const response = await request(API_BASE_URL)
      .get('/api/admin/deployments/1/health');

    expect(response.status).toBe(401);
  });

  it('should return 401 for update without auth token', async () => {
    const response = await request(API_BASE_URL)
      .post('/api/admin/deployments/1/update')
      .send({ restartServices: true });

    expect(response.status).toBe(401);
  });

  it('should return 401 for destroy without auth token', async () => {
    const response = await request(API_BASE_URL)
      .post('/api/admin/deployments/1/destroy')
      .send({ removeVolumes: true });

    expect(response.status).toBe(401);
  });
});

describe('E2E: Error Handling', () => {
  beforeAll(async () => {
    authToken = await setupTestAuth();
  });

  it('should handle non-existent deployment gracefully for health', async () => {
    if (!authToken) {
      console.warn('Skipping - no auth');
      return;
    }

    const response = await request(API_BASE_URL)
      .get('/api/admin/deployments/99999999-9999-9999-9999-999999999999/health')
      .set('Authorization', `Bearer ${authToken}`);

    expect(response.status).toBe(404);
    expect(response.body.success).toBe(false);
    expect(response.body.error).toContain('not found');
  });

  it('should handle non-existent deployment gracefully for destroy', async () => {
    if (!authToken) {
      console.warn('Skipping - no auth');
      return;
    }

    const response = await request(API_BASE_URL)
      .post('/api/admin/deployments/99999999-9999-9999-9999-999999999999/destroy')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ removeVolumes: true });

    expect(response.status).toBe(404);
    expect(response.body.success).toBe(false);
  });
});
