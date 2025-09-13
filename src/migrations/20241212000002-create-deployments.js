'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('deployments', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER
      },
      name: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true
      },
      display_name: {
        type: Sequelize.STRING,
        allowNull: false
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      status: {
        type: Sequelize.ENUM('active', 'inactive', 'suspended', 'pending_setup', 'maintenance'),
        allowNull: false,
        defaultValue: 'pending_setup'
      },
      database_name: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true
      },
      domain: {
        type: Sequelize.STRING,
        allowNull: true,
        unique: true
      },
      subdomain: {
        type: Sequelize.STRING,
        allowNull: true,
        unique: true
      },
      configuration: {
        type: Sequelize.JSON,
        allowNull: true,
        defaultValue: {}
      },
      limits: {
        type: Sequelize.JSON,
        allowNull: true,
        defaultValue: {
          max_users: 50,
          max_players: 100,
          max_storage_mb: 1000,
          max_teams: 1
        }
      },
      billing_info: {
        type: Sequelize.JSON,
        allowNull: true
      },
      contact_email: {
        type: Sequelize.STRING,
        allowNull: false
      },
      contact_name: {
        type: Sequelize.STRING,
        allowNull: false
      },
      phone: {
        type: Sequelize.STRING,
        allowNull: true
      },
      organization: {
        type: Sequelize.STRING,
        allowNull: true
      },
      deployment_date: {
        type: Sequelize.DATE,
        allowNull: true
      },
      last_activity: {
        type: Sequelize.DATE,
        allowNull: true
      },
      health_status: {
        type: Sequelize.ENUM('healthy', 'warning', 'critical', 'unknown'),
        defaultValue: 'unknown'
      },
      version: {
        type: Sequelize.STRING,
        allowNull: true
      },
      backup_enabled: {
        type: Sequelize.BOOLEAN,
        defaultValue: true
      },
      monitoring_enabled: {
        type: Sequelize.BOOLEAN,
        defaultValue: true
      },
      created_by: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: {
          model: 'admin_users',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      updated_by: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'admin_users',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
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
    await queryInterface.addIndex('deployments', ['status']);
    await queryInterface.addIndex('deployments', ['created_by']);
    await queryInterface.addIndex('deployments', ['contact_email']);
    await queryInterface.addIndex('deployments', ['organization']);
    await queryInterface.addIndex('deployments', ['health_status']);
    await queryInterface.addIndex('deployments', ['name'], { unique: true });
    await queryInterface.addIndex('deployments', ['database_name'], { unique: true });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('deployments');
  }
};
