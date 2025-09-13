'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('deployment_users', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER
      },
      deployment_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'deployments',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      user_id: {
        type: Sequelize.INTEGER,
        allowNull: false
      },
      email: {
        type: Sequelize.STRING,
        allowNull: false
      },
      first_name: {
        type: Sequelize.STRING,
        allowNull: false
      },
      last_name: {
        type: Sequelize.STRING,
        allowNull: false
      },
      role: {
        type: Sequelize.STRING,
        allowNull: false
      },
      is_active: {
        type: Sequelize.BOOLEAN,
        defaultValue: true
      },
      last_login: {
        type: Sequelize.DATE,
        allowNull: true
      },
      team_id: {
        type: Sequelize.INTEGER,
        allowNull: true
      },
      team_name: {
        type: Sequelize.STRING,
        allowNull: true
      },
      phone: {
        type: Sequelize.STRING,
        allowNull: true
      },
      avatar_url: {
        type: Sequelize.STRING,
        allowNull: true
      },
      oauth_provider: {
        type: Sequelize.STRING,
        allowNull: true
      },
      metadata: {
        type: Sequelize.JSON,
        allowNull: true,
        defaultValue: {}
      },
      usage_stats: {
        type: Sequelize.JSON,
        allowNull: true,
        defaultValue: {}
      },
      synced_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.NOW
      },
      sync_status: {
        type: Sequelize.ENUM('synced', 'pending', 'error'),
        defaultValue: 'synced'
      },
      sync_error: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      created_at: {
        allowNull: false,
        type: Sequelize.DATE
      },
      updated_at: {
        allowNull: false,
        type: Sequelize.DATE
      }
    });

    // Add indexes
    await queryInterface.addIndex('deployment_users', ['deployment_id']);
    await queryInterface.addIndex('deployment_users', ['email']);
    await queryInterface.addIndex('deployment_users', ['user_id', 'deployment_id'], { unique: true });
    await queryInterface.addIndex('deployment_users', ['is_active']);
    await queryInterface.addIndex('deployment_users', ['role']);
    await queryInterface.addIndex('deployment_users', ['last_login']);
    await queryInterface.addIndex('deployment_users', ['sync_status']);
    await queryInterface.addIndex('deployment_users', ['synced_at']);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('deployment_users');
  }
};
