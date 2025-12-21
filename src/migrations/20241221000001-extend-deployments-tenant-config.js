'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // First, update the status ENUM to include new deployment lifecycle states
    // PostgreSQL requires dropping and recreating the ENUM type
    await queryInterface.sequelize.query(`
      ALTER TYPE "enum_deployments_status" ADD VALUE IF NOT EXISTS 'pending';
      ALTER TYPE "enum_deployments_status" ADD VALUE IF NOT EXISTS 'provisioning';
      ALTER TYPE "enum_deployments_status" ADD VALUE IF NOT EXISTS 'updating';
      ALTER TYPE "enum_deployments_status" ADD VALUE IF NOT EXISTS 'failed';
      ALTER TYPE "enum_deployments_status" ADD VALUE IF NOT EXISTS 'destroying';
      ALTER TYPE "enum_deployments_status" ADD VALUE IF NOT EXISTS 'destroyed';
    `);

    // Add server_host column for tracking which host server the deployment is running on
    await queryInterface.addColumn('deployments', 'server_host', {
      type: Sequelize.STRING(255),
      allowNull: true,
      comment: 'Host server where this deployment is running'
    });

    // Add ports column for storing allocated ports per service
    await queryInterface.addColumn('deployments', 'ports', {
      type: Sequelize.JSON,
      allowNull: true,
      defaultValue: {
        backend: null,
        frontend: null,
        postgres: null
      },
      comment: 'Allocated ports for each service (backend, frontend, postgres)'
    });

    // Add service_health column for detailed health status per service
    await queryInterface.addColumn('deployments', 'service_health', {
      type: Sequelize.JSON,
      allowNull: true,
      defaultValue: {
        backend: { status: 'unknown', last_check: null, message: null },
        frontend: { status: 'unknown', last_check: null, message: null },
        database: { status: 'unknown', last_check: null, message: null }
      },
      comment: 'Detailed health status per service with last check timestamp'
    });

    // Add container_ids column for Docker container tracking
    await queryInterface.addColumn('deployments', 'container_ids', {
      type: Sequelize.JSON,
      allowNull: true,
      defaultValue: {},
      comment: 'Docker container IDs for each service (backend, frontend, postgres)'
    });

    // Add network_id column for Docker network tracking
    await queryInterface.addColumn('deployments', 'network_id', {
      type: Sequelize.STRING,
      allowNull: true,
      comment: 'Docker network ID for this tenant'
    });

    // Add volume_ids column for Docker volume tracking
    await queryInterface.addColumn('deployments', 'volume_ids', {
      type: Sequelize.JSON,
      allowNull: true,
      defaultValue: {},
      comment: 'Docker volume IDs for data persistence'
    });

    // Add secrets column for encrypted secrets reference
    await queryInterface.addColumn('deployments', 'secrets', {
      type: Sequelize.JSON,
      allowNull: true,
      comment: 'Encrypted secrets reference (JWT secret hash, DB password hash - NOT plaintext)'
    });

    // Add last_deployed_at column for tracking last successful deployment
    await queryInterface.addColumn('deployments', 'last_deployed_at', {
      type: Sequelize.DATE,
      allowNull: true,
      comment: 'Timestamp of the last successful deployment or update'
    });

    // Add deployment_error column for storing error messages
    await queryInterface.addColumn('deployments', 'deployment_error', {
      type: Sequelize.TEXT,
      allowNull: true,
      comment: 'Error message from last failed deployment operation'
    });

    // Add indexes for efficient querying
    await queryInterface.addIndex('deployments', ['server_host'], {
      name: 'deployments_server_host_idx'
    });

    await queryInterface.addIndex('deployments', ['last_deployed_at'], {
      name: 'deployments_last_deployed_at_idx'
    });
  },

  async down(queryInterface, Sequelize) {
    // Remove indexes first
    await queryInterface.removeIndex('deployments', 'deployments_server_host_idx');
    await queryInterface.removeIndex('deployments', 'deployments_last_deployed_at_idx');

    // Remove columns in reverse order
    await queryInterface.removeColumn('deployments', 'deployment_error');
    await queryInterface.removeColumn('deployments', 'last_deployed_at');
    await queryInterface.removeColumn('deployments', 'secrets');
    await queryInterface.removeColumn('deployments', 'volume_ids');
    await queryInterface.removeColumn('deployments', 'network_id');
    await queryInterface.removeColumn('deployments', 'container_ids');
    await queryInterface.removeColumn('deployments', 'service_health');
    await queryInterface.removeColumn('deployments', 'ports');
    await queryInterface.removeColumn('deployments', 'server_host');

    // Note: ENUM values cannot be removed in PostgreSQL without recreating the type
    // The new status values will remain in the ENUM but won't affect functionality
  }
};
