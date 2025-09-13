const { DataTypes } = require('sequelize');
const { adminSequelize } = require('../config/database');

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
    comment: 'Unique deployment/tenant name (used in URLs)'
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
    type: DataTypes.ENUM('active', 'inactive', 'suspended', 'pending_setup', 'maintenance'),
    allowNull: false,
    defaultValue: 'pending_setup',
    comment: 'Current status of the deployment'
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
    }
  ]
});

// Instance methods
Deployment.prototype.isActive = function() {
  return this.status === 'active';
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

Deployment.prototype.updateLastActivity = async function() {
  return this.update({ last_activity: new Date() });
};

module.exports = Deployment;
