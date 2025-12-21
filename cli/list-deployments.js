#!/usr/bin/env node

/**
 * Tenant Listing and Status CLI Tool
 * Lists all deployments (tenant instances) with their status
 *
 * Usage: node cli/list-deployments.js [options]
 */

require('dotenv').config();

const path = require('path');

// Colors for terminal output (matching provision.js)
const colors = {
  RED: '\x1b[0;31m',
  GREEN: '\x1b[0;32m',
  YELLOW: '\x1b[1;33m',
  BLUE: '\x1b[0;34m',
  CYAN: '\x1b[0;36m',
  GRAY: '\x1b[0;90m',
  NC: '\x1b[0m' // No Color
};

// Status colors for visual differentiation
const statusColors = {
  active: colors.GREEN,
  pending: colors.YELLOW,
  pending_setup: colors.YELLOW,
  provisioning: colors.CYAN,
  inactive: colors.GRAY,
  suspended: colors.YELLOW,
  maintenance: colors.YELLOW,
  updating: colors.CYAN,
  failed: colors.RED,
  destroying: colors.RED,
  destroyed: colors.GRAY
};

// Health colors
const healthColors = {
  healthy: colors.GREEN,
  warning: colors.YELLOW,
  critical: colors.RED,
  unknown: colors.GRAY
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

  print(colors.BLUE, `Usage: node ${script} [options]`);
  console.log('');
  console.log('List all tenant deployments with their status and health information.');
  console.log('');
  console.log('Options:');
  console.log('  --status STATUS     Filter by deployment status');
  console.log('                      Values: pending, provisioning, active, inactive, suspended,');
  console.log('                              pending_setup, maintenance, updating, failed, destroying, destroyed');
  console.log('  --health HEALTH     Filter by health status');
  console.log('                      Values: healthy, warning, critical, unknown');
  console.log('  --server HOST       Filter by server host');
  console.log('  --tenant SLUG       Show details for a specific tenant by slug/name');
  console.log('  --verbose, -v       Show detailed information for each deployment');
  console.log('  --json              Output result as JSON');
  console.log('  --quiet             Suppress headers and formatting');
  console.log('  --help, -h          Show this help message');
  console.log('');
  console.log('Examples:');
  print(colors.CYAN, `  node ${script}`);
  print(colors.CYAN, `  node ${script} --status active`);
  print(colors.CYAN, `  node ${script} --status failed --verbose`);
  print(colors.CYAN, `  node ${script} --tenant college-of-america`);
  print(colors.CYAN, `  node ${script} --health critical --json`);
  console.log('');
  console.log('Environment Variables:');
  console.log('  ADMIN_DB_HOST       PostgreSQL host for admin database');
  console.log('  ADMIN_DB_NAME       Admin database name');
  console.log('  ADMIN_DB_USER       Database user');
  console.log('  ADMIN_DB_PASSWORD   Database password');
}

/**
 * Parse command line arguments
 */
function parseArgs() {
  const args = process.argv.slice(2);

  // Check for help flag first
  if (args.includes('--help') || args.includes('-h')) {
    printUsage();
    process.exit(0);
  }

  const config = {
    status: null,
    health: null,
    serverHost: null,
    tenant: null,
    verbose: false,
    jsonOutput: false,
    quiet: false
  };

  // Parse arguments
  let i = 0;
  while (i < args.length) {
    const arg = args[i];

    switch (arg) {
      case '--status':
        config.status = args[++i];
        break;
      case '--health':
        config.health = args[++i];
        break;
      case '--server':
        config.serverHost = args[++i];
        break;
      case '--tenant':
        config.tenant = args[++i];
        break;
      case '--verbose':
      case '-v':
        config.verbose = true;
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

  return config;
}

/**
 * Format a date for display
 */
function formatDate(date) {
  if (!date) return 'N/A';
  const d = new Date(date);
  return d.toISOString().replace('T', ' ').substring(0, 19);
}

/**
 * Format a date as relative time
 */
function formatRelativeTime(date) {
  if (!date) return 'Never';
  const now = Date.now();
  const then = new Date(date).getTime();
  const diffMs = now - then;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatDate(date).substring(0, 10);
}

/**
 * Pad a string to a fixed width
 */
function padRight(str, len) {
  const s = String(str || '');
  return s.length >= len ? s.substring(0, len) : s + ' '.repeat(len - s.length);
}

/**
 * Print deployment details in verbose mode
 */
function printDeploymentDetails(deployment) {
  const statusColor = statusColors[deployment.status] || colors.NC;
  const healthColor = healthColors[deployment.health_status] || colors.NC;

  print(colors.BLUE, '─'.repeat(60));
  console.log(`  ${colors.CYAN}Tenant:${colors.NC}         ${deployment.name}`);
  console.log(`  ${colors.CYAN}Display Name:${colors.NC}   ${deployment.display_name}`);
  console.log(`  ${colors.CYAN}ID:${colors.NC}             ${deployment.id}`);
  console.log(`  ${colors.CYAN}Status:${colors.NC}         ${statusColor}${deployment.status}${colors.NC}`);
  console.log(`  ${colors.CYAN}Health:${colors.NC}         ${healthColor}${deployment.health_status}${colors.NC}`);
  console.log('');
  console.log(`  ${colors.CYAN}Contact:${colors.NC}        ${deployment.contact_name} <${deployment.contact_email}>`);
  if (deployment.organization) {
    console.log(`  ${colors.CYAN}Organization:${colors.NC}   ${deployment.organization}`);
  }
  console.log('');
  console.log(`  ${colors.CYAN}Server Host:${colors.NC}    ${deployment.server_host || 'N/A'}`);
  console.log(`  ${colors.CYAN}Database:${colors.NC}       ${deployment.database_name}`);
  if (deployment.subdomain) {
    console.log(`  ${colors.CYAN}Subdomain:${colors.NC}      ${deployment.subdomain}`);
  }
  if (deployment.domain) {
    console.log(`  ${colors.CYAN}Domain:${colors.NC}         ${deployment.domain}`);
  }
  console.log('');

  if (deployment.ports && (deployment.ports.backend || deployment.ports.frontend)) {
    console.log(`  ${colors.CYAN}Ports:${colors.NC}`);
    if (deployment.ports.backend) console.log(`    Backend:   ${deployment.ports.backend}`);
    if (deployment.ports.frontend) console.log(`    Frontend:  ${deployment.ports.frontend}`);
    if (deployment.ports.database || deployment.ports.postgres) {
      console.log(`    Database:  ${deployment.ports.database || deployment.ports.postgres}`);
    }
    console.log('');
  }

  if (deployment.service_health) {
    console.log(`  ${colors.CYAN}Service Health:${colors.NC}`);
    for (const [service, health] of Object.entries(deployment.service_health)) {
      const svcColor = healthColors[health.status] || colors.NC;
      const lastCheck = health.last_check ? formatRelativeTime(health.last_check) : 'Never';
      console.log(`    ${padRight(service + ':', 12)} ${svcColor}${padRight(health.status, 10)}${colors.NC} (${lastCheck})`);
    }
    console.log('');
  }

  console.log(`  ${colors.CYAN}Created:${colors.NC}        ${formatDate(deployment.createdAt)}`);
  if (deployment.last_deployed_at) {
    console.log(`  ${colors.CYAN}Last Deployed:${colors.NC}  ${formatDate(deployment.last_deployed_at)}`);
  }
  if (deployment.last_activity) {
    console.log(`  ${colors.CYAN}Last Activity:${colors.NC}  ${formatRelativeTime(deployment.last_activity)}`);
  }

  if (deployment.deployment_error) {
    console.log('');
    print(colors.RED, `  Error: ${deployment.deployment_error}`);
  }
}

/**
 * Print deployments in table format
 */
function printDeploymentsTable(deployments) {
  // Table header
  const headers = ['ID', 'TENANT', 'DISPLAY NAME', 'STATUS', 'HEALTH', 'SERVER', 'CREATED'];
  const widths = [6, 20, 25, 14, 10, 15, 12];

  // Print header
  let headerLine = '';
  for (let i = 0; i < headers.length; i++) {
    headerLine += padRight(headers[i], widths[i]) + ' ';
  }
  print(colors.CYAN, headerLine);
  print(colors.GRAY, '─'.repeat(headerLine.length));

  // Print rows
  for (const d of deployments) {
    const statusColor = statusColors[d.status] || colors.NC;
    const healthColor = healthColors[d.health_status] || colors.NC;

    let row = '';
    row += padRight(d.id, widths[0]) + ' ';
    row += padRight(d.name, widths[1]) + ' ';
    row += padRight(d.display_name, widths[2]) + ' ';

    // Status with color
    process.stdout.write(row);
    process.stdout.write(`${statusColor}${padRight(d.status, widths[3])}${colors.NC} `);
    process.stdout.write(`${healthColor}${padRight(d.health_status, widths[4])}${colors.NC} `);
    process.stdout.write(padRight(d.server_host || 'N/A', widths[5]) + ' ');
    process.stdout.write(formatDate(d.createdAt).substring(0, 10) + '\n');
  }
}

/**
 * Main listing function
 */
async function listDeployments(config) {
  if (!config.quiet) {
    print(colors.BLUE, '========================================');
    print(colors.BLUE, '  Tenant Deployments');
    print(colors.BLUE, '========================================');
    console.log('');
  }

  // Load models and check database connection
  let Deployment, adminSequelize;
  try {
    const models = require('../src/models');
    Deployment = models.Deployment;
    adminSequelize = models.adminSequelize;

    // Test connection
    await adminSequelize.authenticate();
    if (!config.quiet && !config.jsonOutput) {
      print(colors.GREEN, 'Database connected');
      console.log('');
    }
  } catch (dbError) {
    error(`Cannot connect to admin database: ${dbError.message}`);
  }

  // Build query filters
  const where = {};

  if (config.status) {
    // Validate status value
    const validStatuses = Deployment.STATUSES;
    if (!validStatuses.includes(config.status)) {
      error(`Invalid status: ${config.status}. Valid values: ${validStatuses.join(', ')}`);
    }
    where.status = config.status;
  }

  if (config.health) {
    const validHealth = ['healthy', 'warning', 'critical', 'unknown'];
    if (!validHealth.includes(config.health)) {
      error(`Invalid health status: ${config.health}. Valid values: ${validHealth.join(', ')}`);
    }
    where.health_status = config.health;
  }

  if (config.serverHost) {
    where.server_host = config.serverHost;
  }

  if (config.tenant) {
    where.name = config.tenant;
  }

  // Query deployments
  let deployments;
  try {
    deployments = await Deployment.findAll({
      where,
      order: [['createdAt', 'DESC']]
    });
  } catch (queryError) {
    error(`Failed to query deployments: ${queryError.message}`);
  }

  // Handle single tenant query
  if (config.tenant) {
    if (deployments.length === 0) {
      if (config.jsonOutput) {
        console.log(JSON.stringify({ error: `Tenant not found: ${config.tenant}` }, null, 2));
        process.exit(1);
      }
      error(`Tenant not found: ${config.tenant}`);
    }

    const deployment = deployments[0];

    if (config.jsonOutput) {
      console.log(JSON.stringify({
        id: deployment.id,
        name: deployment.name,
        display_name: deployment.display_name,
        status: deployment.status,
        health_status: deployment.health_status,
        contact_email: deployment.contact_email,
        contact_name: deployment.contact_name,
        organization: deployment.organization,
        server_host: deployment.server_host,
        database_name: deployment.database_name,
        subdomain: deployment.subdomain,
        domain: deployment.domain,
        ports: deployment.ports,
        service_health: deployment.service_health,
        version: deployment.version,
        backup_enabled: deployment.backup_enabled,
        monitoring_enabled: deployment.monitoring_enabled,
        created_at: deployment.createdAt,
        updated_at: deployment.updatedAt,
        last_deployed_at: deployment.last_deployed_at,
        last_activity: deployment.last_activity,
        deployment_error: deployment.deployment_error
      }, null, 2));
    } else {
      printDeploymentDetails(deployment);
    }

    return;
  }

  // Handle list output
  if (config.jsonOutput) {
    const output = {
      count: deployments.length,
      filters: {
        status: config.status || null,
        health: config.health || null,
        server_host: config.serverHost || null
      },
      deployments: deployments.map(d => ({
        id: d.id,
        name: d.name,
        display_name: d.display_name,
        status: d.status,
        health_status: d.health_status,
        contact_email: d.contact_email,
        organization: d.organization,
        server_host: d.server_host,
        ports: d.ports,
        created_at: d.createdAt,
        last_deployed_at: d.last_deployed_at
      }))
    };
    console.log(JSON.stringify(output, null, 2));
    return;
  }

  // Summary statistics
  if (!config.quiet) {
    const statusCounts = {};
    const healthCounts = {};

    for (const d of deployments) {
      statusCounts[d.status] = (statusCounts[d.status] || 0) + 1;
      healthCounts[d.health_status] = (healthCounts[d.health_status] || 0) + 1;
    }

    console.log(`Found ${deployments.length} deployment(s)`);

    if (Object.keys(statusCounts).length > 0) {
      const statusSummary = Object.entries(statusCounts)
        .map(([s, c]) => `${statusColors[s] || ''}${s}${colors.NC}: ${c}`)
        .join(', ');
      console.log(`Status: ${statusSummary}`);
    }

    if (Object.keys(healthCounts).length > 0) {
      const healthSummary = Object.entries(healthCounts)
        .map(([h, c]) => `${healthColors[h] || ''}${h}${colors.NC}: ${c}`)
        .join(', ');
      console.log(`Health: ${healthSummary}`);
    }

    console.log('');
  }

  if (deployments.length === 0) {
    if (!config.quiet) {
      print(colors.YELLOW, 'No deployments found matching the criteria.');
    }
    return;
  }

  // Print output
  if (config.verbose) {
    for (const deployment of deployments) {
      printDeploymentDetails(deployment);
    }
  } else {
    printDeploymentsTable(deployments);
  }

  if (!config.quiet) {
    console.log('');
    print(colors.GRAY, `Use --verbose for detailed information, or --tenant <slug> for a specific tenant`);
  }
}

/**
 * Main entry point
 */
async function main() {
  try {
    const config = parseArgs();
    await listDeployments(config);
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
  listDeployments,
  printUsage
};
