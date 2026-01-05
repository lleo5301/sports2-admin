const express = require('express');
const { body, validationResult } = require('express-validator');
const speakeasy = require('speakeasy');
const QRCode = require('qrcode');
const { AdminUser } = require('../models');
const { protect, generateAdminToken, requireSuperAdmin } = require('../middleware/adminAuth');
const { passwordValidator } = require('../utils/passwordValidator');
const logger = require('../utils/logger');

const router = express.Router();

// @route   POST /api/admin/auth/login
// @desc    Authenticate admin user & get token
// @access  Public
router.post('/login', [
  body('email').isEmail().normalizeEmail(),
  body('password').exists(),
  body('totp_token').optional({ checkFalsy: true }).isLength({ min: 6, max: 6 })
], async (req, res) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ 
        success: false, 
        error: 'Validation failed',
        details: errors.array() 
      });
    }

    const { email, password, totp_token } = req.body;

    // Check for admin user
    const adminUser = await AdminUser.findOne({ 
      where: { email }
    });

    if (!adminUser) {
      return res.status(401).json({ 
        success: false, 
        error: 'Invalid credentials' 
      });
    }

    // Check if account is locked
    if (adminUser.isLocked()) {
      return res.status(401).json({ 
        success: false, 
        error: 'Account is temporarily locked due to failed login attempts' 
      });
    }

    // Check if admin user is active
    if (!adminUser.is_active) {
      return res.status(401).json({ 
        success: false, 
        error: 'Account is deactivated' 
      });
    }

    // Check password
    const isMatch = await adminUser.matchPassword(password);
    if (!isMatch) {
      await adminUser.incrementLoginAttempts();
      return res.status(401).json({ 
        success: false, 
        error: 'Invalid credentials' 
      });
    }

    // Check 2FA if enabled
    if (adminUser.two_factor_enabled) {
      if (!totp_token) {
        return res.status(401).json({ 
          success: false, 
          error: 'Two-factor authentication token required',
          requires_2fa: true
        });
      }

      const verified = speakeasy.totp.verify({
        secret: adminUser.two_factor_secret,
        encoding: 'base32',
        token: totp_token,
        window: parseInt(process.env.TOTP_WINDOW) || 2
      });

      if (!verified) {
        await adminUser.incrementLoginAttempts();
        return res.status(401).json({ 
          success: false, 
          error: 'Invalid two-factor authentication token' 
        });
      }
    }

    // Reset login attempts and update last login
    await adminUser.resetLoginAttempts();

    // Generate token
    const token = generateAdminToken(adminUser.id);

    res.json({
      success: true,
      data: {
        id: adminUser.id,
        email: adminUser.email,
        first_name: adminUser.first_name,
        last_name: adminUser.last_name,
        role: adminUser.role,
        permissions: adminUser.permissions,
        two_factor_enabled: adminUser.two_factor_enabled,
        token
      }
    });
  } catch (error) {
    logger.error('Admin login error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error during login'
    });
  }
});

// @route   POST /api/admin/auth/register
// @desc    Register new admin user (super admin only)
// @access  Private (Super Admin)
router.post('/register', [
  protect,
  requireSuperAdmin,
  body('email').isEmail().normalizeEmail(),
  passwordValidator,
  body('first_name').trim().isLength({ min: 1, max: 50 }),
  body('last_name').trim().isLength({ min: 1, max: 50 }),
  body('role').isIn(['super_admin', 'admin', 'support'])
], async (req, res) => {
  try {
    // Check for validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ 
        success: false, 
        error: 'Validation failed',
        details: errors.array() 
      });
    }

    const { email, password, first_name, last_name, role, permissions } = req.body;

    // Check if admin user already exists
    const existingUser = await AdminUser.findOne({ where: { email } });
    if (existingUser) {
      return res.status(400).json({ 
        success: false, 
        error: 'Admin user already exists with this email' 
      });
    }

    // Create admin user
    const adminUser = await AdminUser.create({
      email,
      password,
      first_name,
      last_name,
      role,
      permissions: permissions || [],
      created_by: req.adminUser.id
    });

    res.status(201).json({
      success: true,
      data: {
        id: adminUser.id,
        email: adminUser.email,
        first_name: adminUser.first_name,
        last_name: adminUser.last_name,
        role: adminUser.role,
        permissions: adminUser.permissions,
        is_active: adminUser.is_active
      }
    });
  } catch (error) {
    logger.error('Admin registration error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error during registration'
    });
  }
});

// @route   GET /api/admin/auth/me
// @desc    Get current admin user profile
// @access  Private
router.get('/me', protect, async (req, res) => {
  try {
    res.json({
      success: true,
      data: {
        id: req.adminUser.id,
        email: req.adminUser.email,
        first_name: req.adminUser.first_name,
        last_name: req.adminUser.last_name,
        role: req.adminUser.role,
        permissions: req.adminUser.permissions,
        is_active: req.adminUser.is_active,
        last_login: req.adminUser.last_login,
        two_factor_enabled: req.adminUser.two_factor_enabled,
        created_at: req.adminUser.created_at
      }
    });
  } catch (error) {
    logger.error('Get admin profile error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error getting profile'
    });
  }
});

// @route   POST /api/admin/auth/setup-2fa
// @desc    Setup two-factor authentication
// @access  Private
router.post('/setup-2fa', protect, async (req, res) => {
  try {
    if (req.adminUser.two_factor_enabled) {
      return res.status(400).json({ 
        success: false, 
        error: 'Two-factor authentication is already enabled' 
      });
    }

    // Generate secret
    const secret = speakeasy.generateSecret({
      name: `${req.adminUser.email} (Sports2 Admin)`,
      issuer: process.env.TOTP_ISSUER || 'Sports2 Admin'
    });

    // Generate QR code
    const qrCodeUrl = await QRCode.toDataURL(secret.otpauth_url);

    // Save secret (temporarily, not enabled yet)
    await req.adminUser.update({
      two_factor_secret: secret.base32
    });

    res.json({
      success: true,
      data: {
        secret: secret.base32,
        qr_code: qrCodeUrl,
        manual_entry_key: secret.base32
      }
    });
  } catch (error) {
    logger.error('Setup 2FA error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error setting up 2FA'
    });
  }
});

// @route   POST /api/admin/auth/verify-2fa
// @desc    Verify and enable two-factor authentication
// @access  Private
router.post('/verify-2fa', [
  protect,
  body('token').isLength({ min: 6, max: 6 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ 
        success: false, 
        error: 'Validation failed',
        details: errors.array() 
      });
    }

    const { token } = req.body;

    if (!req.adminUser.two_factor_secret) {
      return res.status(400).json({ 
        success: false, 
        error: 'Two-factor authentication setup not initiated' 
      });
    }

    // Verify token
    const verified = speakeasy.totp.verify({
      secret: req.adminUser.two_factor_secret,
      encoding: 'base32',
      token,
      window: parseInt(process.env.TOTP_WINDOW) || 2
    });

    if (!verified) {
      return res.status(400).json({ 
        success: false, 
        error: 'Invalid verification token' 
      });
    }

    // Enable 2FA
    await req.adminUser.update({
      two_factor_enabled: true
    });

    res.json({
      success: true,
      message: 'Two-factor authentication enabled successfully'
    });
  } catch (error) {
    logger.error('Verify 2FA error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error verifying 2FA'
    });
  }
});

// @route   POST /api/admin/auth/disable-2fa
// @desc    Disable two-factor authentication
// @access  Private
router.post('/disable-2fa', [
  protect,
  body('password').exists()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ 
        success: false, 
        error: 'Validation failed',
        details: errors.array() 
      });
    }

    const { password } = req.body;

    // Verify password
    const isMatch = await req.adminUser.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({ 
        success: false, 
        error: 'Invalid password' 
      });
    }

    // Disable 2FA
    await req.adminUser.update({
      two_factor_enabled: false,
      two_factor_secret: null
    });

    res.json({
      success: true,
      message: 'Two-factor authentication disabled successfully'
    });
  } catch (error) {
    logger.error('Disable 2FA error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error disabling 2FA'
    });
  }
});

// @route   POST /api/admin/auth/logout
// @desc    Logout admin user
// @access  Private
router.post('/logout', protect, async (req, res) => {
  try {
    // In a stateless JWT system, logout is handled client-side
    // But we can log the logout event
    logger.info('Admin user logged out', { email: req.adminUser.email });

    res.json({
      success: true,
      message: 'Logged out successfully'
    });
  } catch (error) {
    logger.error('Admin logout error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error during logout'
    });
  }
});

module.exports = router;
