#!/usr/bin/env node

/**
 * Tenant Destroy CLI Tool
 * Safely tears down a tenant instance and cleans up resources
 *
 * Usage: node cli/destroy.js <tenant_identifier> [options]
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

  print(colors.BLUE, `Usage: node ${script} <tenant_identifier> [options]`);
  console.log('');
  console.log('Arguments:');
  console.log('  tenant_identifier   Tenant slug or deployment ID');
  console.log('                      Example: "college-of-america" or deployment UUID');
  console.log('');
  console.log('Options:');
  console.log('  --keep-volumes      Keep data volumes (database, uploads) after destroy');
  console.log('  --force             Force destroy even if deployment is in certain states');
  console.log('  --skip-docker       Skip Docker container removal (for testing)');
  console.log('  --dry-run           Show what would be done without making changes');
  console.log('  --json              Output result as JSON');
  console.log('  --quiet             Suppress non-essential output');
  console.log('  --yes, -y           Skip confirmation prompt');
  console.log('  --help, -h          Show this help message');
  console.log('');
  console.log('Examples:');
  print(colors.CYAN, `  node ${script} texas-college`);
  print(colors.CYAN, `  node ${script} texas-college --keep-volumes`);
  print(colors.CYAN, `  node ${script} texas-college --dry-run`);
  print(colors.CYAN, `  node ${script} texas-college --force --yes`);
  console.log('');
  console.log('Environment Variables:');
  console.log('  ADMIN_DB_HOST       PostgreSQL host for admin database');
  console.log('  ADMIN_DB_NAME       Admin database name');
  console.log('  ADMIN_DB_USER       Database user');
  console.log('  ADMIN_DB_PASSWORD   Database password');
  console.log('');
  print(colors.YELLOW, 'WARNING: This operation is destructive and cannot be undone!');
  console.log('         Use --keep-volumes to preserve database data.');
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

  const config = {
    tenantIdentifier: args[0],
    keepVolumes: false,
    force: false,
    skipDocker: false,
    dryRun: false,
    jsonOutput: false,
    quiet: false,
    skipConfirmation: false
  };

  // Parse optional arguments
  let i = 1;
  while (i < args.length) {
    const arg = args[i];

    switch (arg) {
      case '--keep-volumes':
        config.keepVolumes = true;
        break;
      case '--force':
        config.force = true;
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
      case '--yes':
      case '-y':
        config.skipConfirmation = true;
        break;
      default:
        error(`Unknown option: ${arg}`);
    }
    i++;
  }

  return config;
}

/**
 * Validate tenant identifier format
 * Can be a slug (lowercase, letters, numbers, hyphens) or UUID
 */
function validateTenantIdentifier(identifier) {
  if (!identifier || typeof identifier !== 'string') {
    return { valid: false, error: 'Tenant identifier is required' };
  }

  // UUID format
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (uuidRegex.test(identifier)) {
    return { valid: true, type: 'uuid' };
  }

  // Slug format
  if (/^[a-z][a-z0-9-]*$/.test(identifier)) {
    if (identifier.length >= 3 && identifier.length <= 63) {
      return { valid: true, type: 'slug' };
    }
    return { valid: false, error: 'Tenant slug must be between 3 and 63 characters' };
  }

  return {
    valid: false,
    error: 'Tenant identifier must be a valid slug (lowercase letters, numbers, hyphens) or UUID'
  };
}

/**
 * Prompt for confirmation
 */
async function promptConfirmation(message) {
  return new Promise((resolve) => {
    const readline = require('readline');
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    rl.question(`${message} [y/N]: `, (answer) => {
      rl.close();
      resolve(answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes');
    });
  });
}

/**
 * Find deployment by identifier (slug or UUID)
 */
async function findDeployment(Deployment, identifier, identifierType) {
  if (identifierType === 'uuid') {
    return await Deployment.findByPk(identifier);
  } else {
    return await Deployment.findOne({
      where: { name: identifier }
    });
  }
}

/**
 * Main destroy function
 */
async function destroy(config) {
  const startTime = Date.now();

  if (!config.quiet) {
    print(colors.RED, '========================================');
    print(colors.RED, '  Tenant Instance Destruction');
    print(colors.RED, '========================================');
    console.log('');
  }

  // Validate identifier
  const identifierValidation = validateTenantIdentifier(config.tenantIdentifier);
  if (!identifierValidation.valid) {
    error(identifierValidation.error);
  }

  // Load models and check database connection
  if (!config.quiet) {
    print(colors.BLUE, '[1/4] Connecting to admin database...');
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

  // Find the deployment
  if (!config.quiet) {
    print(colors.BLUE, '[2/4] Looking up deployment...');
  }

  const deployment = await findDeployment(Deployment, config.tenantIdentifier, identifierValidation.type);

  if (!deployment) {
    error(`Deployment not found: ${config.tenantIdentifier}`);
  }

  const tenantSlug = deployment.name;
  const tenantName = deployment.display_name || tenantSlug;

  if (!config.quiet) {
    print(colors.GREEN, `  Found deployment: ${tenantName}`);
    console.log('');

    print(colors.YELLOW, 'Deployment Details:');
    console.log(`  ID:           ${deployment.id}`);
    console.log(`  Slug:         ${tenantSlug}`);
    console.log(`  Name:         ${tenantName}`);
    console.log(`  Status:       ${deployment.status}`);
    console.log(`  Server:       ${deployment.server_host || 'N/A'}`);
    if (deployment.ports) {
      console.log(`  Backend Port: ${deployment.ports.backend || 'N/A'}`);
      console.log(`  Frontend Port: ${deployment.ports.frontend || 'N/A'}`);
    }
    console.log('');
  }

  // Check if deployment can be destroyed
  const destroyableStatuses = ['active', 'inactive', 'failed', 'pending_setup', 'maintenance'];
  if (!destroyableStatuses.includes(deployment.status) && !config.force) {
    if (deployment.status === 'destroyed') {
      error(`Deployment "${tenantSlug}" is already destroyed`);
    } else if (deployment.status === 'destroying') {
      error(`Deployment "${tenantSlug}" is currently being destroyed`);
    } else if (deployment.status === 'provisioning' || deployment.status === 'updating') {
      error(`Deployment "${tenantSlug}" is in ${deployment.status} state. Use --force to override`);
    }
  }

  // Dry run - exit before making changes
  if (config.dryRun) {
    if (config.jsonOutput) {
      console.log(JSON.stringify({
        success: true,
        dry_run: true,
        message: 'Dry run - no changes made',
        deployment: {
          id: deployment.id,
          tenant_slug: tenantSlug,
          tenant_name: tenantName,
          status: deployment.status,
          server_host: deployment.server_host,
          ports: deployment.ports
        },
        options: {
          keep_volumes: config.keepVolumes,
          force: config.force
        },
        would_remove: {
          containers: [`${tenantSlug}_backend`, `${tenantSlug}_frontend`, `${tenantSlug}_postgres`],
          network: `${tenantSlug}_network`,
          volumes: config.keepVolumes ? [] : [`${tenantSlug}_postgres_data`, `${tenantSlug}_uploads`]
        }
      }, null, 2));
    } else {
      print(colors.YELLOW, 'DRY RUN - No changes will be made');
      console.log('');
      console.log('The following would be removed:');
      console.log(`  - Containers: ${tenantSlug}_backend, ${tenantSlug}_frontend, ${tenantSlug}_postgres`);
      console.log(`  - Network: ${tenantSlug}_network`);
      if (!config.keepVolumes) {
        console.log(`  - Volumes: ${tenantSlug}_postgres_data, ${tenantSlug}_uploads`);
        print(colors.RED, '  WARNING: Database data will be permanently deleted!');
      } else {
        console.log(`  - Volumes: PRESERVED (--keep-volumes)`);
      }
    }
    return;
  }

  // Confirmation prompt
  if (!config.skipConfirmation && !config.quiet) {
    console.log('');
    print(colors.RED, '!!! WARNING: This will permanently destroy the tenant instance !!!');
    if (!config.keepVolumes) {
      print(colors.RED, '!!! All data including the database will be deleted !!!');
    }
    console.log('');

    const confirmed = await promptConfirmation(`Are you sure you want to destroy "${tenantName}"?`);
    if (!confirmed) {
      print(colors.YELLOW, 'Destruction cancelled.');
      process.exit(0);
    }
    console.log('');
  }

  // Perform destruction
  if (!config.quiet) {
    print(colors.BLUE, '[3/4] Destroying tenant resources...');
  }

  let destroyResult = null;

  if (!config.skipDocker) {
    try {
      const deploymentController = require('../src/controllers/deploymentController');

      destroyResult = await deploymentController.destroyTenant({
        deploymentId: deployment.id,
        adminUser: { id: null, email: 'cli@system' }
      }, {
        removeVolumes: !config.keepVolumes,
        force: config.force
      });

      if (!config.quiet) {
        print(colors.GREEN, '  Docker resources destroyed successfully');
      }
    } catch (dockerError) {
      if (config.jsonOutput) {
        console.log(JSON.stringify({
          success: false,
          error: dockerError.message,
          deployment_id: deployment.id,
          tenant_slug: tenantSlug,
          note: 'Docker destruction failed. The deployment record may still exist.'
        }, null, 2));
        process.exit(1);
      } else {
        error(`Docker destruction failed: ${dockerError.message}`);
      }
    }
  } else {
    if (!config.quiet) {
      print(colors.YELLOW, '  Docker destruction skipped (--skip-docker flag)');
    }

    // Just update the deployment status in database
    await deployment.update({
      status: 'destroyed',
      container_ids: {},
      network_id: null,
      deployment_error: null
    });

    destroyResult = {
      success: true,
      deployment_id: deployment.id,
      tenant_slug: tenantSlug,
      status: 'destroyed',
      resources_removed: { containers: [], network: null, volumes: [] },
      volumes_removed: !config.keepVolumes
    };
  }

  // Reload deployment to get updated data
  await deployment.reload();

  if (!config.quiet) {
    print(colors.BLUE, '[4/4] Cleanup complete');
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);

  // Output result
  if (config.jsonOutput) {
    const result = {
      success: true,
      deployment_id: deployment.id,
      tenant_slug: tenantSlug,
      tenant_name: tenantName,
      status: deployment.status,
      volumes_removed: !config.keepVolumes,
      destroyed_at: new Date().toISOString(),
      elapsed_seconds: parseFloat(elapsed)
    };

    if (destroyResult) {
      result.resources_removed = destroyResult.resources_removed;
    }

    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log('');
    print(colors.GREEN, '========================================');
    print(colors.GREEN, '  Tenant Instance Destroyed Successfully');
    print(colors.GREEN, '========================================');
    console.log('');
    console.log(`Deployment ID:    ${deployment.id}`);
    console.log(`Tenant Slug:      ${tenantSlug}`);
    console.log(`Status:           ${deployment.status}`);
    console.log(`Elapsed Time:     ${elapsed}s`);
    console.log('');

    print(colors.YELLOW, 'Resources Removed:');
    console.log(`  Containers:     Removed`);
    console.log(`  Network:        Removed`);
    console.log(`  Volumes:        ${config.keepVolumes ? 'PRESERVED' : 'Removed'}`);
    console.log('');

    if (config.keepVolumes) {
      print(colors.YELLOW, 'Note:');
      console.log('  Database volumes were preserved. To fully remove all data,');
      console.log('  run the destroy command again without --keep-volumes or');
      console.log('  manually remove Docker volumes:');
      print(colors.CYAN, `    docker volume rm ${tenantSlug}_postgres_data ${tenantSlug}_uploads`);
    }
  }
}

/**
 * Main entry point
 */
async function main() {
  try {
    const config = parseArgs();
    await destroy(config);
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
  validateTenantIdentifier,
  destroy,
  printUsage
};
