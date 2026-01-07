const jwt = require('jsonwebtoken');
const { AdminUser } = require('../models');
const logger = require('../utils/logger');

const protect = async (req, res, next) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    try {
      // Get token from header
      token = req.headers.authorization.split(' ')[1];

      // Verify token
      const decoded = jwt.verify(token, process.env.ADMIN_JWT_SECRET);

      // Get admin user from token
      req.adminUser = await AdminUser.findByPk(decoded.id, {
        attributes: { exclude: ['password', 'two_factor_secret'] }
      });

      if (!req.adminUser) {
        return res.status(401).json({ 
          success: false, 
          error: 'Admin user not found' 
        });
      }

      // Check if admin user is active
      if (!req.adminUser.is_active) {
        return res.status(401).json({ 
          success: false, 
          error: 'Admin account is deactivated' 
        });
      }

      // Check if account is locked
      if (req.adminUser.isLocked()) {
        return res.status(401).json({ 
          success: false, 
          error: 'Admin account is temporarily locked' 
        });
      }

      next();
    } catch (error) {
      logger.error('Admin token verification error:', error);
      return res.status(401).json({
        success: false,
        error: 'Not authorized'
      });
    }
  } else {
    return res.status(401).json({ 
      success: false, 
      error: 'Not authorized, no token' 
    });
  }
};

// Middleware to check if admin user has specific role
const requireRole = (roles) => {
  return (req, res, next) => {
    if (!req.adminUser) {
      return res.status(401).json({ 
        success: false, 
        error: 'Authentication required' 
      });
    }

    const userRole = req.adminUser.role;
    const allowedRoles = Array.isArray(roles) ? roles : [roles];

    if (!allowedRoles.includes(userRole)) {
      return res.status(403).json({ 
        success: false, 
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}` 
      });
    }

    next();
  };
};

// Middleware to check if admin user has specific permission
const requirePermission = (permission) => {
  return (req, res, next) => {
    if (!req.adminUser) {
      return res.status(401).json({ 
        success: false, 
        error: 'Authentication required' 
      });
    }

    if (!req.adminUser.hasPermission(permission)) {
      return res.status(403).json({ 
        success: false, 
        error: `Access denied. Required permission: ${permission}` 
      });
    }

    next();
  };
};

// Middleware to check if admin user is super admin
const requireSuperAdmin = requireRole('super_admin');

// Middleware to check if admin user is at least admin level
const requireAdmin = requireRole(['super_admin', 'admin']);

// Generate JWT token for admin user
const generateAdminToken = (id) => {
  return jwt.sign({ id }, process.env.ADMIN_JWT_SECRET, {
    expiresIn: process.env.ADMIN_JWT_EXPIRE || '7d',
  });
};

module.exports = {
  protect,
  requireRole,
  requirePermission,
  requireSuperAdmin,
  requireAdmin,
  generateAdminToken
};
