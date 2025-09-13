const { DataTypes } = require('sequelize');
const { adminSequelize } = require('../config/database');
const bcrypt = require('bcryptjs');

const AdminUser = adminSequelize.define('AdminUser', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  email: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
    validate: {
      isEmail: true
    },
    comment: 'Admin user email address'
  },
  password: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      len: [6, 100]
    },
    comment: 'Hashed password'
  },
  first_name: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      len: [1, 50]
    },
    comment: 'First name'
  },
  last_name: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      len: [1, 50]
    },
    comment: 'Last name'
  },
  role: {
    type: DataTypes.ENUM('super_admin', 'admin', 'support'),
    allowNull: false,
    defaultValue: 'admin',
    comment: 'Admin role level'
  },
  permissions: {
    type: DataTypes.JSON,
    allowNull: true,
    defaultValue: [],
    comment: 'Specific permissions for this admin user'
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    comment: 'Whether the admin user is active'
  },
  last_login: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Last login timestamp'
  },
  login_attempts: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
    comment: 'Failed login attempts counter'
  },
  locked_until: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Account lock expiration time'
  },
  two_factor_enabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
    comment: 'Whether 2FA is enabled'
  },
  two_factor_secret: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'TOTP secret for 2FA'
  },
  created_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'admin_users',
      key: 'id'
    },
    comment: 'Admin user who created this account'
  }
}, {
  tableName: 'admin_users',
  hooks: {
    beforeCreate: async (user) => {
      if (user.password) {
        const salt = await bcrypt.genSalt(parseInt(process.env.BCRYPT_ROUNDS) || 12);
        user.password = await bcrypt.hash(user.password, salt);
      }
    },
    beforeUpdate: async (user) => {
      if (user.changed('password') && user.password) {
        const salt = await bcrypt.genSalt(parseInt(process.env.BCRYPT_ROUNDS) || 12);
        user.password = await bcrypt.hash(user.password, salt);
      }
    }
  },
  indexes: [
    {
      fields: ['email']
    },
    {
      fields: ['role']
    },
    {
      fields: ['is_active']
    },
    {
      fields: ['created_by']
    }
  ]
});

// Instance method to check password
AdminUser.prototype.matchPassword = async function(enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// Instance method to get full name
AdminUser.prototype.getFullName = function() {
  return `${this.first_name} ${this.last_name}`;
};

// Instance method to check if account is locked
AdminUser.prototype.isLocked = function() {
  return this.locked_until && this.locked_until > Date.now();
};

// Instance method to increment login attempts
AdminUser.prototype.incrementLoginAttempts = async function() {
  // If we have a previous lock that has expired, restart at 1
  if (this.locked_until && this.locked_until < Date.now()) {
    return this.update({
      login_attempts: 1,
      locked_until: null
    });
  }
  
  const updates = { login_attempts: this.login_attempts + 1 };
  
  // Lock account after 5 failed attempts for 2 hours
  if (updates.login_attempts >= 5) {
    updates.locked_until = Date.now() + 2 * 60 * 60 * 1000; // 2 hours
  }
  
  return this.update(updates);
};

// Instance method to reset login attempts
AdminUser.prototype.resetLoginAttempts = async function() {
  return this.update({
    login_attempts: 0,
    locked_until: null,
    last_login: new Date()
  });
};

// Instance method to check permissions
AdminUser.prototype.hasPermission = function(permission) {
  if (this.role === 'super_admin') return true;
  return this.permissions && this.permissions.includes(permission);
};

module.exports = AdminUser;
