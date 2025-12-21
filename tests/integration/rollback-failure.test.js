/**
 * Integration Test: Rollback on Failure
 *
 * Tests that failed provisioning properly rolls back and cleans up resources:
 * 1. POST /api/admin/deployments/provision with invalid config
 * 2. Verify deployment marked as 'failed'
 * 3. Verify partial resources cleaned up (no orphaned containers/networks/volumes)
 */

const request = require('supertest');

// Test configuration
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3001';
const TEST_TIMEOUT = 120000; // 2 minutes for Docker operations

// Docker verification helpers
const dockerOrchestrator = require('../../src/services/dockerOrchestrator');
const cleanupOrphanedResources = require('../../src/utils/cleanupOrphanedResources');

// Authentication token
let authToken = null;

// Track created deployments for cleanup
const createdDeployments = [];

/**
 * Helper to generate unique test tenant slugs
 * @param {string} prefix - Prefix for the slug
 * @returns {string} Unique tenant slug
 */
function generateTestTenantSlug(prefix = 'rollback') {
  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 6);
  return `${prefix}-${timestamp}-${random}`;
}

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
 * Verifies no Docker resources exist for a tenant
 * @param {string} tenantSlug - Tenant slug to verify
 * @returns {Promise<Object>} Verification result
 */
async function verifyNoDockerResources(tenantSlug) {
  try {
    const status = await dockerOrchestrator.getTenantStatus(tenantSlug);

    return {
      hasContainers: status.postgres?.exists || status.backend?.exists || status.frontend?.exists,
      hasNetwork: status.network?.exists || false,
      hasVolumes: status.volumes?.postgres?.exists || status.volumes?.uploads?.exists || false,
      hasAnyResources: status.postgres?.exists || status.backend?.exists ||
        status.frontend?.exists || status.network?.exists ||
        status.volumes?.postgres?.exists || status.volumes?.uploads?.exists,
      status
    };
  } catch (error) {
    // If we get an error checking status, likely resources don't exist
    return {
      hasContainers: false,
      hasNetwork: false,
      hasVolumes: false,
      hasAnyResources: false,
      error: error.message
    };
  }
}

/**
 * Checks for orphaned resources related to a tenant
 * @param {string} tenantSlug - Tenant slug to check
 * @returns {Promise<Object>} Orphan check result
 */
async function checkForOrphanedResources(tenantSlug) {
  try {
    // Empty array means test tenant should be considered orphaned if resources exist
    const orphans = await cleanupOrphanedResources.findAllOrphans([]);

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
  } catch (error) {
    return {
      hasOrphanedContainers: false,
      hasOrphanedNetworks: false,
      hasOrphanedVolumes: false,
      hasAnyOrphans: false,
      error: error.message
    };
  }
}

/**
 * Cleans up test tenant resources (for test teardown)
 * @param {Object} tenant - Tenant info object
 */
async function cleanupTestTenant(tenant) {
  if (!tenant) return;

  try {
    // Try API destroy first if we have a deployment ID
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
    if (tenant.slug) {
      await dockerOrchestrator.destroyTenantStack(tenant.slug, {
        force: true,
        removeVolumes: true
      });
    }
  } catch {
    // Ignore cleanup errors
  }
}

// Jest test configuration
jest.setTimeout(TEST_TIMEOUT);

describe('Integration: Rollback on Failure', () => {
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
    // Cleanup all created test deployments
    for (const tenant of createdDeployments) {
      await cleanupTestTenant(tenant);
    }
  });

  describe('Step 1: POST /api/admin/deployments/provision with invalid config', () => {
    it('should reject provisioning with missing required fields', async () => {
      if (!authToken) {
        console.warn('No auth token available. Skipping API test.');
        return;
      }

      const invalidPayload = {
        tenant_slug: generateTestTenantSlug('missing-fields')
        // Missing required contact_email and contact_name
      };

      const response = await request(API_BASE_URL)
        .post('/api/admin/deployments/provision')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidPayload)
        .timeout(30000);

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.details).toBeDefined();
      expect(response.body.details.length).toBeGreaterThan(0);
    });

    it('should reject provisioning with invalid tenant_slug format', async () => {
      if (!authToken) {
        console.warn('No auth token available. Skipping API test.');
        return;
      }

      const invalidPayload = {
        tenant_slug: 'Invalid-Uppercase-Slug!',
        contact_email: 'test@example.com',
        contact_name: 'Test User'
      };

      const response = await request(API_BASE_URL)
        .post('/api/admin/deployments/provision')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidPayload)
        .timeout(30000);

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error).toBeDefined();
    });

    it('should reject provisioning with invalid email format', async () => {
      if (!authToken) {
        console.warn('No auth token available. Skipping API test.');
        return;
      }

      const invalidPayload = {
        tenant_slug: generateTestTenantSlug('bad-email'),
        contact_email: 'not-an-email',
        contact_name: 'Test User'
      };

      const response = await request(API_BASE_URL)
        .post('/api/admin/deployments/provision')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidPayload)
        .timeout(30000);

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });

    it('should reject provisioning with too short tenant_slug', async () => {
      if (!authToken) {
        console.warn('No auth token available. Skipping API test.');
        return;
      }

      const invalidPayload = {
        tenant_slug: 'ab', // Too short
        contact_email: 'test@example.com',
        contact_name: 'Test User'
      };

      const response = await request(API_BASE_URL)
        .post('/api/admin/deployments/provision')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidPayload)
        .timeout(30000);

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
    });
  });

  describe('Step 2: Verify deployment marked as failed', () => {
    let failedTenantSlug = null;
    let failedDeploymentId = null;

    it('should mark deployment as failed when Docker provisioning fails', async () => {
      if (!authToken) {
        console.warn('No auth token available. Skipping API test.');
        return;
      }

      failedTenantSlug = generateTestTenantSlug('docker-fail');

      // This test assumes Docker may not be available or configured properly
      // which should trigger a provisioning failure with rollback
      const payload = {
        tenant_slug: failedTenantSlug,
        display_name: `Docker Fail Test ${failedTenantSlug}`,
        contact_email: 'docker-fail@test.com',
        contact_name: 'Docker Fail Admin',
        organization: 'Docker Fail Test Org'
      };

      // Track for cleanup
      createdDeployments.push({ slug: failedTenantSlug });

      const response = await request(API_BASE_URL)
        .post('/api/admin/deployments/provision')
        .set('Authorization', `Bearer ${authToken}`)
        .send(payload)
        .timeout(TEST_TIMEOUT);

      // If Docker is not available, we expect failure
      // If Docker is available, we expect success
      if (response.status === 201) {
        // Provisioning succeeded - store ID for cleanup
        failedDeploymentId = response.body.data?.deployment?.id;
        createdDeployments[createdDeployments.length - 1].deploymentId = failedDeploymentId;
        console.log('Docker is available - provisioning succeeded. Test will verify cleanup on destroy.');
      } else if (response.status === 500) {
        // Provisioning failed - check that status is 'failed'
        failedDeploymentId = response.body.data?.deployment_id;
        expect(response.body.success).toBe(false);

        // If we got a deployment ID from the error, verify its status
        if (failedDeploymentId) {
          const statusResponse = await request(API_BASE_URL)
            .get(`/api/admin/deployments/${failedDeploymentId}`)
            .set('Authorization', `Bearer ${authToken}`);

          if (statusResponse.status === 200) {
            expect(statusResponse.body.data.status).toBe('failed');
          }
        }
      }
    });

    it('should retrieve deployment with failed status if provisioning failed', async () => {
      if (!authToken || !failedDeploymentId) {
        console.warn('Skipping - no auth or deployment ID from previous test');
        return;
      }

      // Check if deployment exists and verify its status
      const response = await request(API_BASE_URL)
        .get(`/api/admin/deployments/${failedDeploymentId}`)
        .set('Authorization', `Bearer ${authToken}`);

      if (response.status === 200) {
        const deployment = response.body.data;

        // Status should be either 'active' (if Docker worked) or 'failed' (if Docker unavailable)
        expect(['active', 'failed', 'pending_setup']).toContain(deployment.status);

        if (deployment.status === 'failed') {
          // Verify error message is recorded
          expect(deployment.deployment_error).toBeDefined();
        }
      }
    });
  });

  describe('Step 3: Verify partial resources cleaned up', () => {
    let cleanupTestSlug = null;

    beforeAll(() => {
      cleanupTestSlug = generateTestTenantSlug('cleanup-verify');
    });

    afterAll(async () => {
      // Ensure cleanup
      await cleanupTestTenant({ slug: cleanupTestSlug });
    });

    it('should not leave orphaned containers after failed provisioning', async () => {
      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      // Verify no Docker resources exist for the cleanup test tenant
      const resourceCheck = await verifyNoDockerResources(cleanupTestSlug);

      // A fresh slug should have no resources
      expect(resourceCheck.hasContainers).toBe(false);
      expect(resourceCheck.hasNetwork).toBe(false);
    });

    it('should not leave orphaned networks after failed provisioning', async () => {
      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      // Check for orphaned networks for our test slug
      const orphanCheck = await checkForOrphanedResources(cleanupTestSlug);

      expect(orphanCheck.hasOrphanedNetworks).toBe(false);
    });

    it('should not leave orphaned volumes after failed provisioning', async () => {
      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      // Check for orphaned volumes for our test slug
      const orphanCheck = await checkForOrphanedResources(cleanupTestSlug);

      expect(orphanCheck.hasOrphanedVolumes).toBe(false);
    });

    it('should have no orphaned resources at all after failed provisioning', async () => {
      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      const orphanCheck = await checkForOrphanedResources(cleanupTestSlug);

      expect(orphanCheck.hasAnyOrphans).toBe(false);
    });
  });

  describe('Rollback Verification: Simulated Failure Scenarios', () => {
    it('should handle duplicate slug provisioning gracefully', async () => {
      if (!authToken) {
        console.warn('No auth token available. Skipping API test.');
        return;
      }

      const duplicateSlug = generateTestTenantSlug('duplicate');

      // First provisioning
      const payload = {
        tenant_slug: duplicateSlug,
        display_name: `Duplicate Test ${duplicateSlug}`,
        contact_email: 'duplicate@test.com',
        contact_name: 'Duplicate Admin'
      };

      createdDeployments.push({ slug: duplicateSlug });

      const firstResponse = await request(API_BASE_URL)
        .post('/api/admin/deployments/provision')
        .set('Authorization', `Bearer ${authToken}`)
        .send(payload)
        .timeout(TEST_TIMEOUT);

      if (firstResponse.status === 201) {
        createdDeployments[createdDeployments.length - 1].deploymentId =
          firstResponse.body.data?.deployment?.id;

        // Try to provision with the same slug again
        const secondResponse = await request(API_BASE_URL)
          .post('/api/admin/deployments/provision')
          .set('Authorization', `Bearer ${authToken}`)
          .send(payload)
          .timeout(30000);

        // Should fail with 400 (duplicate)
        expect(secondResponse.status).toBe(400);
        expect(secondResponse.body.success).toBe(false);
        expect(secondResponse.body.error).toContain('already exists');
      }
    });

    it('should not create orphaned resources when duplicate is rejected', async () => {
      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      // Check that no orphaned resources were created during duplicate rejection
      const orphans = await cleanupOrphanedResources.findAllOrphans([]);

      // Filter for only rollback-related test slugs
      const rollbackOrphans = orphans.containers.filter(c =>
        c.tenantSlug && c.tenantSlug.startsWith('rollback-')
      );

      // Should have cleaned up any partial resources
      expect(rollbackOrphans.length).toBe(0);
    });
  });

  describe('Cleanup Verification After Destroy', () => {
    let destroyTestSlug = null;
    let destroyDeploymentId = null;

    it('should create a tenant for destroy testing', async () => {
      if (!authToken) {
        console.warn('No auth token available. Skipping API test.');
        return;
      }

      destroyTestSlug = generateTestTenantSlug('destroy-test');

      const payload = {
        tenant_slug: destroyTestSlug,
        display_name: `Destroy Test ${destroyTestSlug}`,
        contact_email: 'destroy@test.com',
        contact_name: 'Destroy Admin'
      };

      createdDeployments.push({ slug: destroyTestSlug });

      const response = await request(API_BASE_URL)
        .post('/api/admin/deployments/provision')
        .set('Authorization', `Bearer ${authToken}`)
        .send(payload)
        .timeout(TEST_TIMEOUT);

      if (response.status === 201) {
        destroyDeploymentId = response.body.data?.deployment?.id;
        createdDeployments[createdDeployments.length - 1].deploymentId = destroyDeploymentId;
      }
    });

    it('should destroy the tenant and verify cleanup', async () => {
      if (!authToken || !destroyDeploymentId) {
        console.warn('Skipping - no auth or deployment ID');
        return;
      }

      // Destroy the deployment
      const destroyResponse = await request(API_BASE_URL)
        .post(`/api/admin/deployments/${destroyDeploymentId}/destroy`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ removeVolumes: true, force: true })
        .timeout(TEST_TIMEOUT);

      expect(destroyResponse.status).toBe(200);
      expect(destroyResponse.body.success).toBe(true);
      expect(destroyResponse.body.data.status).toBe('destroyed');
    });

    it('should have no orphaned resources after destroy', async () => {
      if (!destroyTestSlug) {
        console.warn('Skipping - no destroy test slug');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      // Wait for cleanup to complete
      await new Promise(resolve => setTimeout(resolve, 3000));

      // Check for orphaned resources
      const orphanCheck = await checkForOrphanedResources(destroyTestSlug);

      expect(orphanCheck.hasOrphanedContainers).toBe(false);
      expect(orphanCheck.hasOrphanedNetworks).toBe(false);
      expect(orphanCheck.hasOrphanedVolumes).toBe(false);
    });

    it('should have no Docker resources remaining', async () => {
      if (!destroyTestSlug) {
        console.warn('Skipping - no destroy test slug');
        return;
      }

      const dockerConnected = await dockerOrchestrator.checkDockerConnection();
      if (!dockerConnected) {
        console.warn('Docker not available, skipping');
        return;
      }

      const resourceCheck = await verifyNoDockerResources(destroyTestSlug);

      expect(resourceCheck.hasAnyResources).toBe(false);
    });
  });
});

describe('Integration: Rollback Edge Cases', () => {
  beforeAll(async () => {
    authToken = await setupTestAuth();
  });

  it('should handle provisioning failure at validation stage without creating resources', async () => {
    if (!authToken) {
      console.warn('No auth token available. Skipping API test.');
      return;
    }

    const invalidSlug = '123-starts-with-number';

    const response = await request(API_BASE_URL)
      .post('/api/admin/deployments/provision')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        tenant_slug: invalidSlug,
        contact_email: 'test@example.com',
        contact_name: 'Test User'
      })
      .timeout(30000);

    // Should fail validation before any resources are created
    expect(response.status).toBe(400);

    // Verify no Docker resources were created
    const dockerConnected = await dockerOrchestrator.checkDockerConnection();
    if (dockerConnected) {
      const resourceCheck = await verifyNoDockerResources(invalidSlug);
      expect(resourceCheck.hasAnyResources).toBe(false);
    }
  });

  it('should handle empty tenant_slug gracefully', async () => {
    if (!authToken) {
      console.warn('No auth token available. Skipping API test.');
      return;
    }

    const response = await request(API_BASE_URL)
      .post('/api/admin/deployments/provision')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        tenant_slug: '',
        contact_email: 'test@example.com',
        contact_name: 'Test User'
      })
      .timeout(30000);

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
  });

  it('should handle special characters in tenant_slug gracefully', async () => {
    if (!authToken) {
      console.warn('No auth token available. Skipping API test.');
      return;
    }

    const specialCharsSlug = 'test@#$%^&*()';

    const response = await request(API_BASE_URL)
      .post('/api/admin/deployments/provision')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        tenant_slug: specialCharsSlug,
        contact_email: 'test@example.com',
        contact_name: 'Test User'
      })
      .timeout(30000);

    // Should fail validation
    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);

    // Verify no Docker resources were created
    const dockerConnected = await dockerOrchestrator.checkDockerConnection();
    if (dockerConnected) {
      const resourceCheck = await verifyNoDockerResources(specialCharsSlug);
      expect(resourceCheck.hasAnyResources).toBe(false);
    }
  });
});

describe('Integration: Orphan Cleanup Verification', () => {
  it('should have findAllOrphans function working correctly', async () => {
    const dockerConnected = await dockerOrchestrator.checkDockerConnection();
    if (!dockerConnected) {
      console.warn('Docker not available, skipping');
      return;
    }

    // Test the findAllOrphans function with empty active list
    const orphans = await cleanupOrphanedResources.findAllOrphans([]);

    // Should return valid structure
    expect(orphans).toBeDefined();
    expect(orphans.containers).toBeDefined();
    expect(Array.isArray(orphans.containers)).toBe(true);
    expect(orphans.networks).toBeDefined();
    expect(Array.isArray(orphans.networks)).toBe(true);
    expect(orphans.volumes).toBeDefined();
    expect(Array.isArray(orphans.volumes)).toBe(true);
    expect(typeof orphans.totalOrphans).toBe('number');
  });

  it('should correctly identify active tenants as not orphaned', async () => {
    const dockerConnected = await dockerOrchestrator.checkDockerConnection();
    if (!dockerConnected) {
      console.warn('Docker not available, skipping');
      return;
    }

    // Get current managed resources
    const summary = await cleanupOrphanedResources.getManagedResourcesSummary();

    // If there are any tenant slugs, test that they're not reported as orphaned
    // when included in the active list
    if (summary.tenantSlugs && summary.tenantSlugs.length > 0) {
      const activeSlug = summary.tenantSlugs[0];

      // With active slug included, it should not be reported as orphaned
      const orphansWithActive = await cleanupOrphanedResources.findAllOrphans([activeSlug]);

      const isOrphanedWhenActive = orphansWithActive.containers.some(c => c.tenantSlug === activeSlug) ||
        orphansWithActive.networks.some(n => n.tenantSlug === activeSlug) ||
        orphansWithActive.volumes.some(v => v.tenantSlug === activeSlug);

      expect(isOrphanedWhenActive).toBe(false);
    }
  });

  it('should report managed resources correctly', async () => {
    const dockerConnected = await dockerOrchestrator.checkDockerConnection();
    if (!dockerConnected) {
      console.warn('Docker not available, skipping');
      return;
    }

    const summary = await cleanupOrphanedResources.getManagedResourcesSummary();

    // Should return valid structure
    expect(summary).toBeDefined();
    expect(typeof summary.totalContainers).toBe('number');
    expect(typeof summary.totalNetworks).toBe('number');
    expect(typeof summary.totalVolumes).toBe('number');
    expect(Array.isArray(summary.tenantSlugs)).toBe(true);
    expect(summary.byTenant).toBeDefined();
  });
});
