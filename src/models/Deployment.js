const { DataTypes } = require('sequelize');
const { adminSequelize } = require('../config/database');

// Deployment status values for lifecycle management
const DEPLOYMENT_STATUSES = [
  'pending',        // Initial state, awaiting provisioning
  'provisioning',   // Resources being created
  'active',         // Running and healthy
  'inactive',       // Manually disabled
  'suspended',      // Suspended for billing/policy
  'pending_setup',  // Legacy status, needs initial configuration
  'maintenance',    // Under maintenance
  'updating',       // Being updated/upgraded
  'failed',         // Provisioning or update failed
  'destroying',     // Being torn down
  'destroyed'       // Fully destroyed (soft delete)
];

const Deployment = adminSequelize.define('Deployment', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
    validate: {
      notEmpty: true,
      len: [1, 100],
      is: /^[a-z0-9-]+$/i // Only alphanumeric and hyphens
    },
    comment: 'Unique deployment/tenant name (used in URLs, same as tenant_slug)'
  },
  display_name: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      notEmpty: true,
      len: [1, 200]
    },
    comment: 'Human-readable display name for the deployment'
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: 'Description of the deployment'
  },
  status: {
    type: DataTypes.ENUM(...DEPLOYMENT_STATUSES),
    allowNull: false,
    defaultValue: 'pending',
    comment: 'Current status of the deployment lifecycle'
  },
  database_name: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
    validate: {
      notEmpty: true,
      len: [1, 63] // PostgreSQL database name limit
    },
    comment: 'Database name for this deployment'
  },
  domain: {
    type: DataTypes.STRING,
    allowNull: true,
    unique: true,
    validate: {
      isUrl: true
    },
    comment: 'Custom domain for this deployment'
  },
  subdomain: {
    type: DataTypes.STRING,
    allowNull: true,
    unique: true,
    validate: {
      is: /^[a-z0-9-]+$/i,
      len: [3, 50]
    },
    comment: 'Subdomain for this deployment (e.g., teamname.sports2.com)'
  },
  configuration: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {},
    comment: 'Deployment-specific configuration settings'
  },
  limits: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {
      max_users: 50,
      max_players: 100,
      max_storage_mb: 1000,
      max_teams: 1
    },
    comment: 'Resource limits for this deployment'
  },
  billing_info: {
    type: DataTypes.JSON,
    allowNull: true,
    comment: 'Billing and subscription information'
  },
  contact_email: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      isEmail: true
    },
    comment: 'Primary contact email for this deployment'
  },
  contact_name: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      notEmpty: true,
      len: [1, 100]
    },
    comment: 'Primary contact name for this deployment'
  },
  phone: {
    type: DataTypes.STRING,
    allowNull: true,
    validate: {
      len: [10, 15]
    },
    comment: 'Contact phone number'
  },
  organization: {
    type: DataTypes.STRING,
    allowNull: true,
    validate: {
      len: [1, 200]
    },
    comment: 'Organization or institution name'
  },
  deployment_date: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Date when deployment was activated'
  },
  last_activity: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Last activity timestamp for this deployment'
  },
  health_status: {
    type: DataTypes.ENUM('healthy', 'warning', 'critical', 'unknown'),
    defaultValue: 'unknown',
    comment: 'Health status of the deployment'
  },
  version: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Deployed version of the application'
  },
  backup_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    comment: 'Whether backups are enabled for this deployment'
  },
  monitoring_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    comment: 'Whether monitoring is enabled for this deployment'
  },
  // Tenant deployment orchestration fields
  server_host: {
    type: DataTypes.STRING,
    allowNull: true,
    validate: {
      len: [1, 255]
    },
    comment: 'Host server where this deployment is running'
  },
  ports: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {
      backend: null,
      frontend: null,
      postgres: null
    },
    comment: 'Allocated ports for each service (backend, frontend, postgres)'
  },
  service_health: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {
      backend: { status: 'unknown', last_check: null, message: null },
      frontend: { status: 'unknown', last_check: null, message: null },
      database: { status: 'unknown', last_check: null, message: null }
    },
    comment: 'Detailed health status per service with last check timestamp'
  },
  container_ids: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {},
    comment: 'Docker container IDs for each service (backend, frontend, postgres)'
  },
  network_id: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Docker network ID for this tenant'
  },
  volume_ids: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {},
    comment: 'Docker volume IDs for data persistence'
  },
  secrets: {
    type: DataTypes.JSON,
    allowNull: true,
    comment: 'Encrypted secrets reference (JWT secret hash, DB password hash - NOT plaintext)'
  },
  last_deployed_at: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Timestamp of the last successful deployment or update'
  },
  deployment_error: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: 'Error message from last failed deployment operation'
  },
  created_by: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'admin_users',
      key: 'id'
    },
    comment: 'Admin user who created this deployment'
  },
  updated_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'admin_users',
      key: 'id'
    },
    comment: 'Admin user who last updated this deployment'
  }
}, {
  tableName: 'deployments',
  indexes: [
    {
      fields: ['status']
    },
    {
      fields: ['created_by']
    },
    {
      fields: ['contact_email']
    },
    {
      fields: ['organization']
    },
    {
      fields: ['health_status']
    },
    {
      unique: true,
      fields: ['name']
    },
    {
      unique: true,
      fields: ['database_name']
    },
    {
      fields: ['server_host']
    },
    {
      fields: ['last_deployed_at']
    }
  ]
});

// Instance methods
Deployment.prototype.isActive = function() {
  return this.status === 'active';
};

Deployment.prototype.isProvisioning = function() {
  return this.status === 'provisioning';
};

Deployment.prototype.isFailed = function() {
  return this.status === 'failed';
};

Deployment.prototype.isDestroyed = function() {
  return this.status === 'destroyed';
};

Deployment.prototype.canBeProvisioned = function() {
  return this.status === 'pending' || this.status === 'failed';
};

Deployment.prototype.canBeUpdated = function() {
  return this.status === 'active' || this.status === 'inactive' || this.status === 'maintenance';
};

Deployment.prototype.canBeDestroyed = function() {
  return !['destroying', 'destroyed', 'provisioning'].includes(this.status);
};

Deployment.prototype.getUrl = function() {
  if (this.domain) {
    return `https://${this.domain}`;
  }
  if (this.subdomain) {
    return `https://${this.subdomain}.sports2.com`;
  }
  return null;
};

Deployment.prototype.getBackendUrl = function() {
  if (this.ports && this.ports.backend && this.server_host) {
    return `http://${this.server_host}:${this.ports.backend}`;
  }
  return null;
};

Deployment.prototype.getFrontendUrl = function() {
  if (this.ports && this.ports.frontend && this.server_host) {
    return `http://${this.server_host}:${this.ports.frontend}`;
  }
  return null;
};

Deployment.prototype.updateLastActivity = async function() {
  return this.update({ last_activity: new Date() });
};

Deployment.prototype.updateStatus = async function(newStatus, error = null) {
  const updates = { status: newStatus };
  if (error) {
    updates.deployment_error = error;
  }
  if (newStatus === 'active') {
    updates.last_deployed_at = new Date();
    updates.deployment_error = null;
  }
  return this.update(updates);
};

Deployment.prototype.updateServiceHealth = async function(serviceName, status, message = null) {
  const currentHealth = this.service_health || {};
  currentHealth[serviceName] = {
    status,
    last_check: new Date().toISOString(),
    message
  };

  // Update overall health_status based on service health
  const healthValues = Object.values(currentHealth);
  let overallHealth = 'healthy';
  if (healthValues.some(h => h.status === 'critical')) {
    overallHealth = 'critical';
  } else if (healthValues.some(h => h.status === 'warning')) {
    overallHealth = 'warning';
  } else if (healthValues.some(h => h.status === 'unknown')) {
    overallHealth = 'unknown';
  }

  return this.update({
    service_health: currentHealth,
    health_status: overallHealth
  });
};

Deployment.prototype.setContainerInfo = async function(containerIds, networkId, volumeIds) {
  return this.update({
    container_ids: containerIds,
    network_id: networkId,
    volume_ids: volumeIds
  });
};

Deployment.prototype.allocatePorts = async function(ports) {
  return this.update({ ports });
};

Deployment.prototype.getTenantSlug = function() {
  return this.name;
};

// Static methods for querying deployments by orchestration status
Deployment.findByStatus = function(status) {
  return this.findAll({ where: { status } });
};

Deployment.findActiveDeployments = function() {
  return this.findAll({ where: { status: 'active' } });
};

Deployment.findPendingDeployments = function() {
  return this.findAll({ where: { status: 'pending' } });
};

Deployment.findFailedDeployments = function() {
  return this.findAll({ where: { status: 'failed' } });
};

Deployment.findByServerHost = function(serverHost) {
  return this.findAll({ where: { server_host: serverHost } });
};

// Export status constants for use in other modules
Deployment.STATUSES = DEPLOYMENT_STATUSES;

module.exports = Deployment;
