#!/usr/bin/env node

/**
 * Tenant Provisioning CLI Tool
 * Creates a complete isolated instance for a tenant (college/organization)
 *
 * Mirrors the functionality of coach-deployments/provision-coach.sh
 * but uses the admin-dashboard orchestration infrastructure
 *
 * Usage: node cli/provision.js <tenant_slug> <tenant_name> <contact_email> [options]
 */

require('dotenv').config();

const path = require('path');

// Colors for terminal output (matching provision-coach.sh)
const colors = {
  RED: '\x1b[0;31m',
  GREEN: '\x1b[0;32m',
  YELLOW: '\x1b[1;33m',
  BLUE: '\x1b[0;34m',
  CYAN: '\x1b[0;36m',
  NC: '\x1b[0m' // No Color
};

/**
 * Print colored output
 */
function print(color, message) {
  process.stdout.write(`${color}${message}${colors.NC}\n`);
}

/**
 * Print error and exit
 */
function error(message) {
  print(colors.RED, `Error: ${message}`);
  process.exit(1);
}

/**
 * Print usage information
 */
function printUsage() {
  const script = path.basename(process.argv[1]);

  print(colors.BLUE, `Usage: node ${script} <tenant_slug> <tenant_name> <contact_email> [options]`);
  console.log('');
  console.log('Arguments:');
  console.log('  tenant_slug     Unique identifier for the tenant (lowercase, alphanumeric, hyphens)');
  console.log('                  Example: "college-of-america", "texas-wildcats"');
  console.log('  tenant_name     Display name for the tenant organization');
  console.log('                  Example: "College of America", "Texas Wildcats"');
  console.log('  contact_email   Primary contact email for the tenant');
  console.log('                  Example: "admin@college.edu"');
  console.log('');
  console.log('Options:');
  console.log('  --contact-name NAME   Contact person name (default: derived from tenant_name)');
  console.log('  --organization ORG    Parent organization name');
  console.log('  --subdomain SUB       Custom subdomain (default: tenant_slug)');
  console.log('  --domain DOMAIN       Custom domain for the instance');
  console.log('  --server-host HOST    Target server host (default: localhost)');
  console.log('  --port-offset N       Port offset from base ports (default: auto-calculated)');
  console.log('  --skip-docker         Skip Docker container creation (for testing)');
  console.log('  --dry-run             Show what would be done without making changes');
  console.log('  --json                Output result as JSON');
  console.log('  --quiet               Suppress non-essential output');
  console.log('  --help, -h            Show this help message');
  console.log('');
  console.log('Examples:');
  print(colors.CYAN, `  node ${script} texas-college "Texas College" admin@texas.edu`);
  print(colors.CYAN, `  node ${script} wildcats-u "Wildcats University" coach@wildcats.edu --organization "Athletics Dept"`);
  print(colors.CYAN, `  node ${script} demo-tenant "Demo Tenant" demo@test.com --dry-run`);
  console.log('');
  console.log('Environment Variables:');
  console.log('  ADMIN_DB_HOST       PostgreSQL host for admin database');
  console.log('  ADMIN_DB_NAME       Admin database name');
  console.log('  ADMIN_DB_USER       Database user');
  console.log('  ADMIN_DB_PASSWORD   Database password');
  console.log('  DEPLOYMENT_SERVER_HOST   Default deployment server host');
}

/**
 * Parse command line arguments
 */
function parseArgs() {
  const args = process.argv.slice(2);

  // Check for help flag first
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printUsage();
    process.exit(args.length === 0 ? 1 : 0);
  }

  // Need at least 3 positional arguments
  if (args.length < 3) {
    print(colors.RED, 'Error: Missing required arguments');
    console.log('');
    printUsage();
    process.exit(1);
  }

  const config = {
    tenantSlug: args[0],
    tenantName: args[1],
    contactEmail: args[2],
    contactName: null,
    organization: null,
    subdomain: null,
    domain: null,
    serverHost: process.env.DEPLOYMENT_SERVER_HOST || 'localhost',
    portOffset: null,
    skipDocker: false,
    dryRun: false,
    jsonOutput: false,
    quiet: false
  };

  // Parse optional arguments
  let i = 3;
  while (i < args.length) {
    const arg = args[i];

    switch (arg) {
      case '--contact-name':
        config.contactName = args[++i];
        break;
      case '--organization':
        config.organization = args[++i];
        break;
      case '--subdomain':
        config.subdomain = args[++i];
        break;
      case '--domain':
        config.domain = args[++i];
        break;
      case '--server-host':
        config.serverHost = args[++i];
        break;
      case '--port-offset':
        config.portOffset = parseInt(args[++i], 10);
        if (isNaN(config.portOffset)) {
          error('Invalid port offset value');
        }
        break;
      case '--skip-docker':
        config.skipDocker = true;
        break;
      case '--dry-run':
        config.dryRun = true;
        break;
      case '--json':
        config.jsonOutput = true;
        config.quiet = true;
        break;
      case '--quiet':
        config.quiet = true;
        break;
      default:
        error(`Unknown option: ${arg}`);
    }
    i++;
  }

  // Derive defaults
  if (!config.contactName) {
    config.contactName = config.tenantName;
  }
  if (!config.subdomain) {
    config.subdomain = config.tenantSlug;
  }

  return config;
}

/**
 * Validate tenant slug format
 * Must be lowercase, start with a letter, contain only letters, numbers, and hyphens
 */
function validateTenantSlug(slug) {
  if (!slug || typeof slug !== 'string') {
    return { valid: false, error: 'Tenant slug is required' };
  }

  if (!/^[a-z][a-z0-9-]*$/.test(slug)) {
    return {
      valid: false,
      error: 'Tenant slug must start with a letter and contain only lowercase letters, numbers, and hyphens'
    };
  }

  if (slug.length < 3) {
    return { valid: false, error: 'Tenant slug must be at least 3 characters' };
  }

  if (slug.length > 63) {
    return { valid: false, error: 'Tenant slug must be 63 characters or less (DNS label limit)' };
  }

  // Check for reserved names
  const reserved = ['admin', 'api', 'www', 'mail', 'ftp', 'localhost', 'test'];
  if (reserved.includes(slug)) {
    return { valid: false, error: `Tenant slug "${slug}" is reserved` };
  }

  return { valid: true };
}

/**
 * Validate email format
 */
function validateEmail(email) {
  if (!email || typeof email !== 'string') {
    return { valid: false, error: 'Contact email is required' };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return { valid: false, error: 'Invalid email format' };
  }

  return { valid: true };
}

/**
 * Main provisioning function
 */
async function provision(config) {
  const startTime = Date.now();

  if (!config.quiet) {
    print(colors.BLUE, '========================================');
    print(colors.BLUE, '  Tenant Instance Provisioning');
    print(colors.BLUE, '========================================');
    console.log('');
  }

  // Validate inputs
  const slugValidation = validateTenantSlug(config.tenantSlug);
  if (!slugValidation.valid) {
    error(slugValidation.error);
  }

  const emailValidation = validateEmail(config.contactEmail);
  if (!emailValidation.valid) {
    error(emailValidation.error);
  }

  if (!config.quiet) {
    print(colors.GREEN, 'Tenant Details:');
    console.log(`  Slug:         ${config.tenantSlug}`);
    console.log(`  Name:         ${config.tenantName}`);
    console.log(`  Contact:      ${config.contactEmail}`);
    console.log(`  Contact Name: ${config.contactName}`);
    if (config.organization) {
      console.log(`  Organization: ${config.organization}`);
    }
    console.log('');

    print(colors.GREEN, 'Network Configuration:');
    console.log(`  Server Host:  ${config.serverHost}`);
    console.log(`  Subdomain:    ${config.subdomain}`);
    if (config.domain) {
      console.log(`  Domain:       ${config.domain}`);
    }
    if (config.portOffset) {
      console.log(`  Port Offset:  ${config.portOffset}`);
    } else {
      console.log(`  Port Offset:  auto`);
    }
    console.log('');
  }

  // Dry run - exit before making changes
  if (config.dryRun) {
    if (config.jsonOutput) {
      console.log(JSON.stringify({
        success: true,
        dry_run: true,
        message: 'Dry run - no changes made',
        config: {
          tenant_slug: config.tenantSlug,
          tenant_name: config.tenantName,
          contact_email: config.contactEmail,
          contact_name: config.contactName,
          organization: config.organization,
          subdomain: config.subdomain,
          domain: config.domain,
          server_host: config.serverHost,
          port_offset: config.portOffset
        }
      }, null, 2));
    } else {
      print(colors.YELLOW, 'DRY RUN - No changes will be made');
      console.log('');
      console.log('The following would be created:');
      console.log(`  - Deployment record for "${config.tenantName}"`);
      console.log(`  - Database: ${config.tenantSlug}_db`);
      console.log(`  - Docker network: ${config.tenantSlug}_network`);
      console.log(`  - Containers: ${config.tenantSlug}_backend, ${config.tenantSlug}_frontend, ${config.tenantSlug}_postgres`);
    }
    return;
  }

  // Import required modules (after dotenv loaded)
  const secretGenerator = require('../src/utils/secretGenerator');
  const portAllocator = require('../src/utils/portAllocator');

  // Generate secure credentials
  if (!config.quiet) {
    print(colors.YELLOW, 'Generating secure credentials...');
  }

  const secrets = secretGenerator.generateDeploymentSecrets();
  const dbName = `${config.tenantSlug}_db`;
  const dbUser = `${config.tenantSlug}_user`;

  if (!config.quiet) {
    print(colors.GREEN, 'Database Configuration:');
    console.log(`  Database:     ${dbName}`);
    console.log(`  User:         ${dbUser}`);
    console.log(`  Password:     ${secrets.dbPassword.substring(0, 4)}****`);
    console.log('');
  }

  // Load models and check database connection
  if (!config.quiet) {
    print(colors.BLUE, '[1/5] Connecting to admin database...');
  }

  let Deployment, adminSequelize;
  try {
    const models = require('../src/models');
    Deployment = models.Deployment;
    adminSequelize = models.adminSequelize;

    // Test connection
    await adminSequelize.authenticate();
    if (!config.quiet) {
      print(colors.GREEN, '  Database connection established');
    }
  } catch (dbError) {
    error(`Cannot connect to admin database: ${dbError.message}`);
  }

  // Check if tenant already exists
  if (!config.quiet) {
    print(colors.BLUE, '[2/5] Checking for existing tenant...');
  }

  const existingDeployment = await Deployment.findOne({
    where: { name: config.tenantSlug }
  });

  if (existingDeployment) {
    error(`Tenant "${config.tenantSlug}" already exists (ID: ${existingDeployment.id}, Status: ${existingDeployment.status})`);
  }

  // Calculate port offset if not provided
  if (!config.quiet) {
    print(colors.BLUE, '[3/5] Allocating ports...');
  }

  let portAllocation;
  if (config.portOffset) {
    // Use specified offset
    portAllocation = {
      offset: config.portOffset,
      ports: {
        backend: portAllocator.DEFAULT_BASE_PORTS.backend + config.portOffset,
        frontend: portAllocator.DEFAULT_BASE_PORTS.frontend + config.portOffset,
        database: portAllocator.DEFAULT_BASE_PORTS.database + config.portOffset
      }
    };
  } else {
    // Get used offsets from existing deployments
    const existingDeployments = await Deployment.findAll({
      where: {
        status: { [require('sequelize').Op.notIn]: ['destroyed', 'failed'] },
        ports: { [require('sequelize').Op.not]: null }
      },
      attributes: ['ports']
    });

    const usedOffsets = existingDeployments
      .filter(d => d.ports?.backend)
      .map(d => d.ports.backend - portAllocator.DEFAULT_BASE_PORTS.backend)
      .filter(offset => offset > 0);

    portAllocation = portAllocator.allocateTenantPorts(usedOffsets);
  }

  if (!config.quiet) {
    console.log(`  Backend Port:  ${portAllocation.ports.backend}`);
    console.log(`  Frontend Port: ${portAllocation.ports.frontend}`);
    console.log(`  Database Port: ${portAllocation.ports.database}`);
    console.log('');
  }

  // Create deployment record
  if (!config.quiet) {
    print(colors.BLUE, '[4/5] Creating deployment record...');
  }

  let deployment;
  try {
    deployment = await Deployment.create({
      name: config.tenantSlug,
      display_name: config.tenantName,
      subdomain: config.subdomain,
      domain: config.domain || null,
      contact_email: config.contactEmail,
      contact_name: config.contactName,
      organization: config.organization || null,
      database_name: dbName,
      status: 'pending_setup',
      server_host: config.serverHost,
      ports: portAllocation.ports,
      service_health: {
        backend: { status: 'unknown', last_check: null },
        frontend: { status: 'unknown', last_check: null },
        database: { status: 'unknown', last_check: null }
      },
      secrets: {
        db_password_set: true,
        jwt_secret_set: true
      }
    });

    if (!config.quiet) {
      print(colors.GREEN, `  Deployment record created (ID: ${deployment.id})`);
    }
  } catch (createError) {
    error(`Failed to create deployment record: ${createError.message}`);
  }

  // Provision Docker containers (unless skipped)
  if (!config.quiet) {
    print(colors.BLUE, '[5/5] Provisioning Docker containers...');
  }

  let provisionResult = null;
  if (!config.skipDocker) {
    try {
      const deploymentController = require('../src/controllers/deploymentController');

      provisionResult = await deploymentController.provisionTenant({
        deploymentId: deployment.id,
        adminUser: { id: null, email: 'cli@system' }
      }, {
        serverHost: config.serverHost
      });

      if (!config.quiet) {
        print(colors.GREEN, '  Docker containers provisioned successfully');
      }
    } catch (dockerError) {
      // If Docker fails, update status and show warning
      await deployment.update({
        status: 'failed',
        deployment_error: dockerError.message
      });

      if (config.jsonOutput) {
        console.log(JSON.stringify({
          success: false,
          error: dockerError.message,
          deployment_id: deployment.id,
          tenant_slug: config.tenantSlug,
          note: 'Deployment record created but Docker provisioning failed. Use --skip-docker to skip container creation.'
        }, null, 2));
        process.exit(1);
      } else {
        print(colors.YELLOW, `  Warning: Docker provisioning failed: ${dockerError.message}`);
        print(colors.YELLOW, '  Deployment record created but containers were not started.');
        print(colors.YELLOW, '  You can manually provision containers or re-run with proper Docker access.');
      }
    }
  } else {
    if (!config.quiet) {
      print(colors.YELLOW, '  Docker provisioning skipped (--skip-docker flag)');
    }
    await deployment.update({ status: 'pending_setup' });
  }

  // Reload deployment to get updated data
  await deployment.reload();

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);

  // Output result
  if (config.jsonOutput) {
    const result = {
      success: true,
      deployment_id: deployment.id,
      tenant_slug: config.tenantSlug,
      tenant_name: config.tenantName,
      status: deployment.status,
      contact_email: config.contactEmail,
      ports: portAllocation.ports,
      server_host: config.serverHost,
      database: {
        name: dbName,
        user: dbUser
      },
      urls: {
        frontend: config.domain
          ? `https://${config.domain}`
          : `http://${config.serverHost}:${portAllocation.ports.frontend}`,
        backend: config.domain
          ? `https://api.${config.domain}`
          : `http://${config.serverHost}:${portAllocation.ports.backend}`,
        api: config.domain
          ? `https://api.${config.domain}/api`
          : `http://${config.serverHost}:${portAllocation.ports.backend}/api`
      },
      provisioned_at: new Date().toISOString(),
      elapsed_seconds: parseFloat(elapsed)
    };

    if (provisionResult) {
      result.containers = provisionResult.services;
      result.network = provisionResult.network;
    }

    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log('');
    print(colors.GREEN, '========================================');
    print(colors.GREEN, '  Tenant Instance Created Successfully!');
    print(colors.GREEN, '========================================');
    console.log('');
    console.log(`Deployment ID:    ${deployment.id}`);
    console.log(`Tenant Slug:      ${config.tenantSlug}`);
    console.log(`Status:           ${deployment.status}`);
    console.log(`Elapsed Time:     ${elapsed}s`);
    console.log('');

    print(colors.YELLOW, 'Access URLs:');
    if (config.domain) {
      console.log(`  Frontend: https://${config.domain}`);
      console.log(`  Backend:  https://api.${config.domain}`);
    } else {
      console.log(`  Frontend: http://${config.serverHost}:${portAllocation.ports.frontend}`);
      console.log(`  Backend:  http://${config.serverHost}:${portAllocation.ports.backend}`);
    }
    console.log('');

    print(colors.YELLOW, 'Database:');
    console.log(`  Name:     ${dbName}`);
    console.log(`  User:     ${dbUser}`);
    console.log(`  Port:     ${portAllocation.ports.database}`);
    console.log('');

    if (deployment.status === 'active' || deployment.status === 'pending_setup') {
      print(colors.YELLOW, 'Next Steps:');
      if (config.skipDocker) {
        console.log('  1. Run Docker provisioning manually or via API');
        console.log('  2. Configure DNS for the subdomain');
        console.log('  3. Set up SSL certificates');
      } else {
        console.log('  1. Configure DNS for the subdomain');
        console.log('  2. Set up SSL certificates');
        console.log('  3. Create admin user for the tenant');
      }
    }
  }
}

/**
 * Main entry point
 */
async function main() {
  try {
    const config = parseArgs();
    await provision(config);
    process.exit(0);
  } catch (err) {
    if (err.message !== 'process.exit') {
      print(colors.RED, `Fatal error: ${err.message}`);
      if (process.env.DEBUG) {
        console.error(err.stack);
      }
    }
    process.exit(1);
  }
}

// Run if executed directly
if (require.main === module) {
  main();
}

// Export for testing
module.exports = {
  parseArgs,
  validateTenantSlug,
  validateEmail,
  provision,
  printUsage
};
