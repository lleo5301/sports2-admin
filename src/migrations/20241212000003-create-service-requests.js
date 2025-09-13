'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('service_requests', {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER
      },
      ticket_number: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true
      },
      deployment_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'deployments',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      request_type: {
        type: Sequelize.ENUM(
          'technical_support',
          'feature_request',
          'bug_report',
          'deployment_issue',
          'billing_inquiry',
          'data_migration',
          'configuration_change',
          'user_management',
          'performance_issue',
          'security_concern',
          'training_request',
          'other'
        ),
        allowNull: false
      },
      priority: {
        type: Sequelize.ENUM('low', 'medium', 'high', 'urgent', 'critical'),
        allowNull: false,
        defaultValue: 'medium'
      },
      status: {
        type: Sequelize.ENUM(
          'open',
          'in_progress',
          'pending_customer',
          'pending_deployment',
          'resolved',
          'closed',
          'cancelled',
          'escalated'
        ),
        allowNull: false,
        defaultValue: 'open'
      },
      title: {
        type: Sequelize.STRING,
        allowNull: false
      },
      description: {
        type: Sequelize.TEXT,
        allowNull: false
      },
      requester_name: {
        type: Sequelize.STRING,
        allowNull: false
      },
      requester_email: {
        type: Sequelize.STRING,
        allowNull: false
      },
      requester_phone: {
        type: Sequelize.STRING,
        allowNull: true
      },
      requester_role: {
        type: Sequelize.STRING,
        allowNull: true
      },
      assigned_to: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'admin_users',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      tags: {
        type: Sequelize.JSON,
        allowNull: true,
        defaultValue: []
      },
      attachments: {
        type: Sequelize.JSON,
        allowNull: true,
        defaultValue: []
      },
      internal_notes: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      customer_notes: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      resolution: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      estimated_hours: {
        type: Sequelize.DECIMAL(5, 2),
        allowNull: true
      },
      actual_hours: {
        type: Sequelize.DECIMAL(5, 2),
        allowNull: true
      },
      due_date: {
        type: Sequelize.DATE,
        allowNull: true
      },
      resolved_at: {
        type: Sequelize.DATE,
        allowNull: true
      },
      closed_at: {
        type: Sequelize.DATE,
        allowNull: true
      },
      customer_satisfaction: {
        type: Sequelize.INTEGER,
        allowNull: true
      },
      follow_up_required: {
        type: Sequelize.BOOLEAN,
        defaultValue: false
      },
      follow_up_date: {
        type: Sequelize.DATE,
        allowNull: true
      },
      escalation_level: {
        type: Sequelize.INTEGER,
        defaultValue: 0
      },
      sla_due_date: {
        type: Sequelize.DATE,
        allowNull: true
      },
      first_response_at: {
        type: Sequelize.DATE,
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
    await queryInterface.addIndex('service_requests', ['ticket_number'], { unique: true });
    await queryInterface.addIndex('service_requests', ['deployment_id']);
    await queryInterface.addIndex('service_requests', ['request_type']);
    await queryInterface.addIndex('service_requests', ['priority']);
    await queryInterface.addIndex('service_requests', ['status']);
    await queryInterface.addIndex('service_requests', ['assigned_to']);
    await queryInterface.addIndex('service_requests', ['requester_email']);
    await queryInterface.addIndex('service_requests', ['due_date']);
    await queryInterface.addIndex('service_requests', ['sla_due_date']);
    await queryInterface.addIndex('service_requests', ['created_at']);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('service_requests');
  }
};
