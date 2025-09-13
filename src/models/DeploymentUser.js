const { DataTypes } = require('sequelize');
const { adminSequelize } = require('../config/database');

const DeploymentUser = adminSequelize.define('DeploymentUser', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  deployment_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'deployments',
      key: 'id'
    },
    comment: 'Associated deployment'
  },
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    comment: 'User ID from the deployment-specific database'
  },
  email: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      isEmail: true
    },
    comment: 'User email address'
  },
  first_name: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      len: [1, 50]
    },
    comment: 'User first name'
  },
  last_name: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      len: [1, 50]
    },
    comment: 'User last name'
  },
  role: {
    type: DataTypes.STRING,
    allowNull: false,
    comment: 'User role within their deployment'
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    comment: 'Whether the user is active'
  },
  last_login: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Last login timestamp'
  },
  team_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    comment: 'Associated team ID in deployment database'
  },
  team_name: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Associated team name'
  },
  phone: {
    type: DataTypes.STRING,
    allowNull: true,
    validate: {
      len: [10, 15]
    },
    comment: 'User phone number'
  },
  avatar_url: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'User avatar URL'
  },
  oauth_provider: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'OAuth provider if applicable'
  },
  metadata: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {},
    comment: 'Additional user metadata'
  },
  usage_stats: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: {},
    comment: 'User usage statistics'
  },
  synced_at: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
    comment: 'When this record was last synced from deployment DB'
  },
  sync_status: {
    type: DataTypes.ENUM('synced', 'pending', 'error'),
    defaultValue: 'synced',
    comment: 'Status of the last sync operation'
  },
  sync_error: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: 'Error message if sync failed'
  }
}, {
  tableName: 'deployment_users',
  indexes: [
    {
      fields: ['deployment_id']
    },
    {
      fields: ['email']
    },
    {
      fields: ['user_id', 'deployment_id'],
      unique: true
    },
    {
      fields: ['is_active']
    },
    {
      fields: ['role']
    },
    {
      fields: ['last_login']
    },
    {
      fields: ['sync_status']
    },
    {
      fields: ['synced_at']
    }
  ]
});

// Instance methods
DeploymentUser.prototype.getFullName = function() {
  return `${this.first_name} ${this.last_name}`;
};

DeploymentUser.prototype.getDaysSinceLastLogin = function() {
  if (!this.last_login) return null;
  
  const now = new Date();
  const lastLogin = new Date(this.last_login);
  const diffTime = Math.abs(now - lastLogin);
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
};

DeploymentUser.prototype.markSyncError = async function(error) {
  return this.update({
    sync_status: 'error',
    sync_error: error.message || error,
    synced_at: new Date()
  });
};

DeploymentUser.prototype.markSynced = async function() {
  return this.update({
    sync_status: 'synced',
    sync_error: null,
    synced_at: new Date()
  });
};

// Static methods
DeploymentUser.findByDeployment = function(deploymentId, options = {}) {
  return this.findAll({
    where: { deployment_id: deploymentId },
    ...options
  });
};

DeploymentUser.findActiveUsers = function(deploymentId = null, options = {}) {
  const where = { is_active: true };
  if (deploymentId) {
    where.deployment_id = deploymentId;
  }
  
  return this.findAll({
    where,
    ...options
  });
};

DeploymentUser.getUsageStats = async function(deploymentId = null) {
  const where = {};
  if (deploymentId) {
    where.deployment_id = deploymentId;
  }
  
  const [results] = await adminSequelize.query(`
    SELECT 
      deployment_id,
      COUNT(*) as total_users,
      COUNT(CASE WHEN is_active = true THEN 1 END) as active_users,
      COUNT(CASE WHEN last_login > NOW() - INTERVAL '30 days' THEN 1 END) as active_last_30_days,
      COUNT(CASE WHEN last_login > NOW() - INTERVAL '7 days' THEN 1 END) as active_last_7_days,
      COUNT(CASE WHEN role = 'head_coach' THEN 1 END) as head_coaches,
      COUNT(CASE WHEN role = 'assistant_coach' THEN 1 END) as assistant_coaches
    FROM deployment_users 
    ${deploymentId ? 'WHERE deployment_id = :deploymentId' : ''}
    GROUP BY deployment_id
  `, {
    replacements: { deploymentId },
    type: adminSequelize.QueryTypes.SELECT
  });
  
  return results;
};

module.exports = DeploymentUser;
