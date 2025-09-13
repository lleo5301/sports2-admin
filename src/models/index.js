const { adminSequelize } = require('../config/database');

// Import admin models
const AdminUser = require('./AdminUser');
const Deployment = require('./Deployment');
const ServiceRequest = require('./ServiceRequest');
const DeploymentUser = require('./DeploymentUser');

// Define associations
// AdminUser associations
AdminUser.hasMany(Deployment, { foreignKey: 'created_by', as: 'CreatedDeployments' });
Deployment.belongsTo(AdminUser, { foreignKey: 'created_by', as: 'Creator' });

AdminUser.hasMany(Deployment, { foreignKey: 'updated_by', as: 'UpdatedDeployments' });
Deployment.belongsTo(AdminUser, { foreignKey: 'updated_by', as: 'Updater' });

AdminUser.hasMany(ServiceRequest, { foreignKey: 'assigned_to', as: 'AssignedRequests' });
ServiceRequest.belongsTo(AdminUser, { foreignKey: 'assigned_to', as: 'AssignedTo' });

AdminUser.belongsTo(AdminUser, { foreignKey: 'created_by', as: 'Creator' });
AdminUser.hasMany(AdminUser, { foreignKey: 'created_by', as: 'CreatedUsers' });

// Deployment associations
Deployment.hasMany(ServiceRequest, { foreignKey: 'deployment_id', as: 'ServiceRequests' });
ServiceRequest.belongsTo(Deployment, { foreignKey: 'deployment_id', as: 'Deployment' });

Deployment.hasMany(DeploymentUser, { foreignKey: 'deployment_id', as: 'Users' });
DeploymentUser.belongsTo(Deployment, { foreignKey: 'deployment_id', as: 'Deployment' });

// Add model methods for easier querying
AdminUser.findActiveAdmins = function(options = {}) {
  return this.findAll({
    where: { is_active: true },
    ...options
  });
};

AdminUser.findByRole = function(role, options = {}) {
  return this.findAll({
    where: { role },
    ...options
  });
};

Deployment.findActive = function(options = {}) {
  return this.findAll({
    where: { status: 'active' },
    ...options
  });
};

Deployment.findByStatus = function(status, options = {}) {
  return this.findAll({
    where: { status },
    ...options
  });
};

ServiceRequest.findOpen = function(options = {}) {
  return this.findAll({
    where: { 
      status: ['open', 'in_progress', 'pending_customer', 'pending_deployment'] 
    },
    ...options
  });
};

ServiceRequest.findByPriority = function(priority, options = {}) {
  return this.findAll({
    where: { priority },
    ...options
  });
};

ServiceRequest.findOverdue = function(options = {}) {
  return this.findAll({
    where: {
      sla_due_date: {
        [adminSequelize.Sequelize.Op.lt]: new Date()
      },
      status: ['open', 'in_progress', 'pending_customer', 'pending_deployment']
    },
    ...options
  });
};

// Sync all models
const syncModels = async () => {
  try {
    await adminSequelize.authenticate();
    console.log('✅ Admin database connection established successfully.');
    
    // Sync models in development and staging
    if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'staging') {
      await adminSequelize.sync({ alter: true });
      console.log('✅ Admin database models synchronized.');
    }
  } catch (error) {
    console.error('❌ Unable to connect to admin database:', error);
    throw error;
  }
};

module.exports = {
  adminSequelize,
  AdminUser,
  Deployment,
  ServiceRequest,
  DeploymentUser,
  syncModels
};
