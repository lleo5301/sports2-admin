const { DataTypes } = require('sequelize');
const { adminSequelize } = require('../config/database');

const ServiceRequest = adminSequelize.define('ServiceRequest', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  ticket_number: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
    comment: 'Unique ticket number for tracking'
  },
  deployment_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'deployments',
      key: 'id'
    },
    comment: 'Associated deployment (if applicable)'
  },
  request_type: {
    type: DataTypes.ENUM(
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
    allowNull: false,
    comment: 'Type of service request'
  },
  priority: {
    type: DataTypes.ENUM('low', 'medium', 'high', 'urgent', 'critical'),
    allowNull: false,
    defaultValue: 'medium',
    comment: 'Request priority level'
  },
  status: {
    type: DataTypes.ENUM(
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
    defaultValue: 'open',
    comment: 'Current status of the request'
  },
  title: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      len: [1, 200]
    },
    comment: 'Brief title of the request'
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: false,
    comment: 'Detailed description of the request'
  },
  requester_name: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      len: [1, 100]
    },
    comment: 'Name of the person making the request'
  },
  requester_email: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      isEmail: true
    },
    comment: 'Email of the person making the request'
  },
  requester_phone: {
    type: DataTypes.STRING,
    allowNull: true,
    validate: {
      len: [10, 15]
    },
    comment: 'Phone number of the requester'
  },
  requester_role: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Role of the requester in their organization'
  },
  assigned_to: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'admin_users',
      key: 'id'
    },
    comment: 'Admin user assigned to handle this request'
  },
  tags: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: [],
    comment: 'Tags for categorization and filtering'
  },
  attachments: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: [],
    comment: 'File attachments related to the request'
  },
  internal_notes: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: 'Internal notes for admin use only'
  },
  customer_notes: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: 'Notes visible to the customer'
  },
  resolution: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: 'Description of how the request was resolved'
  },
  estimated_hours: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: true,
    comment: 'Estimated hours to complete the request'
  },
  actual_hours: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: true,
    comment: 'Actual hours spent on the request'
  },
  due_date: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Due date for the request'
  },
  resolved_at: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Timestamp when request was resolved'
  },
  closed_at: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Timestamp when request was closed'
  },
  customer_satisfaction: {
    type: DataTypes.INTEGER,
    allowNull: true,
    validate: {
      min: 1,
      max: 5
    },
    comment: 'Customer satisfaction rating (1-5)'
  },
  follow_up_required: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
    comment: 'Whether follow-up is required'
  },
  follow_up_date: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Scheduled follow-up date'
  },
  escalation_level: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
    comment: 'Current escalation level (0 = not escalated)'
  },
  sla_due_date: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'SLA due date based on priority'
  },
  first_response_at: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Timestamp of first response to the request'
  }
}, {
  tableName: 'service_requests',
  indexes: [
    {
      fields: ['ticket_number']
    },
    {
      fields: ['deployment_id']
    },
    {
      fields: ['request_type']
    },
    {
      fields: ['priority']
    },
    {
      fields: ['status']
    },
    {
      fields: ['assigned_to']
    },
    {
      fields: ['requester_email']
    },
    {
      fields: ['due_date']
    },
    {
      fields: ['sla_due_date']
    },
    {
      fields: ['created_at']
    }
  ]
});

// Hook to generate ticket number before creation
ServiceRequest.addHook('beforeCreate', (serviceRequest) => {
  if (!serviceRequest.ticket_number) {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substr(2, 5);
    serviceRequest.ticket_number = `SR-${timestamp}-${random}`.toUpperCase();
  }
  
  // Set SLA due date based on priority
  if (!serviceRequest.sla_due_date && serviceRequest.priority) {
    const now = new Date();
    let hoursToAdd = 72; // Default: 3 days
    
    switch (serviceRequest.priority) {
      case 'critical':
        hoursToAdd = 4; // 4 hours
        break;
      case 'urgent':
        hoursToAdd = 8; // 8 hours
        break;
      case 'high':
        hoursToAdd = 24; // 1 day
        break;
      case 'medium':
        hoursToAdd = 72; // 3 days
        break;
      case 'low':
        hoursToAdd = 168; // 1 week
        break;
    }
    
    serviceRequest.sla_due_date = new Date(now.getTime() + hoursToAdd * 60 * 60 * 1000);
  }
});

// Instance methods
ServiceRequest.prototype.isOverdue = function() {
  return this.sla_due_date && new Date() > this.sla_due_date;
};

ServiceRequest.prototype.getDaysOpen = function() {
  const now = new Date();
  const created = new Date(this.created_at);
  const diffTime = Math.abs(now - created);
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
};

ServiceRequest.prototype.markResolved = async function(resolution, adminUserId) {
  return this.update({
    status: 'resolved',
    resolution,
    resolved_at: new Date(),
    updated_by: adminUserId
  });
};

ServiceRequest.prototype.assign = async function(adminUserId, assignedBy) {
  const updates = {
    assigned_to: adminUserId,
    status: this.status === 'open' ? 'in_progress' : this.status
  };
  
  if (!this.first_response_at) {
    updates.first_response_at = new Date();
  }
  
  return this.update(updates);
};

module.exports = ServiceRequest;
