const { Sequelize } = require('sequelize');
const logger = require('../utils/logger');

// Admin database connection (central admin database)
const adminSequelize = new Sequelize(
  process.env.ADMIN_DB_NAME || 'sports2_admin',
  process.env.ADMIN_DB_USER || 'postgres',
  process.env.ADMIN_DB_PASSWORD || 'password',
  {
    host: process.env.ADMIN_DB_HOST || 'localhost',
    port: process.env.ADMIN_DB_PORT || 5432,
    dialect: 'postgres',
    logging: process.env.NODE_ENV === 'development' ? (msg) => logger.debug('DB Query:', msg) : false,
    pool: {
      max: 10,
      min: 0,
      acquire: 30000,
      idle: 10000
    },
    define: {
      timestamps: true,
      underscored: true,
      freezeTableName: true
    },
    dialectOptions: {
      ssl: process.env.ADMIN_DB_HOST !== 'localhost' ? {
        require: true,
        rejectUnauthorized: false
      } : false
    }
  }
);

// Function to create tenant database connection
const createTenantConnection = (databaseName, options = {}) => {
  const host = options.host || process.env.TENANT_DB_HOST || 'localhost';
  return new Sequelize(
    databaseName,
    options.username || process.env.TENANT_DB_USER || 'postgres',
    options.password || process.env.TENANT_DB_PASSWORD || 'password',
    {
      host: host,
      port: options.port || process.env.TENANT_DB_PORT || 5432,
      dialect: 'postgres',
      logging: process.env.NODE_ENV === 'development' ? (msg) => logger.debug('DB Query:', msg) : false,
      pool: {
        max: 5,
        min: 0,
        acquire: 30000,
        idle: 10000
      },
      define: {
        timestamps: true,
        underscored: true,
        freezeTableName: true
      },
      dialectOptions: {
        ssl: host !== 'localhost' ? {
          require: true,
          rejectUnauthorized: false
        } : false
      }
    }
  );
};

// Connection pool for tenant databases
const tenantConnections = new Map();

// Function to get or create tenant connection
const getTenantConnection = (deployment) => {
  const key = `${deployment.database_name}`;
  
  if (!tenantConnections.has(key)) {
    const connection = createTenantConnection(
      deployment.database_name,
      {
        host: deployment.configuration?.db_host || process.env.TENANT_DB_HOST,
        port: deployment.configuration?.db_port || process.env.TENANT_DB_PORT,
        username: deployment.configuration?.db_user || process.env.TENANT_DB_USER,
        password: deployment.configuration?.db_password || process.env.TENANT_DB_PASSWORD
      }
    );
    
    tenantConnections.set(key, connection);
  }
  
  return tenantConnections.get(key);
};

// Function to close tenant connection
const closeTenantConnection = (deployment) => {
  const key = `${deployment.database_name}`;
  
  if (tenantConnections.has(key)) {
    const connection = tenantConnections.get(key);
    connection.close();
    tenantConnections.delete(key);
  }
};

// Function to close all tenant connections
const closeAllTenantConnections = async () => {
  for (const [key, connection] of tenantConnections) {
    try {
      await connection.close();
    } catch (error) {
      logger.error('Error closing tenant connection:', { key, error });
    }
  }
  tenantConnections.clear();
};

// Graceful shutdown
process.on('SIGTERM', closeAllTenantConnections);
process.on('SIGINT', closeAllTenantConnections);

module.exports = {
  adminSequelize,
  createTenantConnection,
  getTenantConnection,
  closeTenantConnection,
  closeAllTenantConnections
};
