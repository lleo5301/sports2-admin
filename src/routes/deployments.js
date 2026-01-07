const express = require('express');
const { body, validationResult, query } = require('express-validator');
const { Op } = require('sequelize');
const { Deployment, AdminUser, ServiceRequest, DeploymentUser } = require('../models');
const { protect, requireAdmin } = require('../middleware/adminAuth');
const { getTenantConnection } = require('../config/database');
const deploymentController = require('../controllers/deploymentController');
const healthChecker = require('../services/healthChecker');
const logger = require('../utils/logger');

const router = express.Router();

// @route   GET /api/admin/deployments
// @desc    Get all deployments with filtering and pagination
// @access  Private (Admin)
router.get('/', [
  protect,
  requireAdmin,
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('status').optional().isIn(['active', 'inactive', 'suspended', 'pending_setup', 'maintenance']),
  query('search').optional().isLength({ min: 1, max: 100 })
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

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;
    const { status, search } = req.query;

    // Build where clause
    const where = {};
    if (status) {
      where.status = status;
    }
    if (search) {
      where[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { display_name: { [Op.iLike]: `%${search}%` } },
        { organization: { [Op.iLike]: `%${search}%` } },
        { contact_email: { [Op.iLike]: `%${search}%` } }
      ];
    }

    const { count, rows: deployments } = await Deployment.findAndCountAll({
      where,
      include: [
        {
          model: AdminUser,
          as: 'Creator',
          attributes: ['id', 'first_name', 'last_name', 'email']
        },
        {
          model: AdminUser,
          as: 'Updater',
          attributes: ['id', 'first_name', 'last_name', 'email']
        }
      ],
      order: [['created_at', 'DESC']],
      limit,
      offset
    });

    res.json({
      success: true,
      data: {
        deployments,
        pagination: {
          current_page: page,
          total_pages: Math.ceil(count / limit),
          total_items: count,
          items_per_page: limit
        }
      }
    });
  } catch (error) {
    logger.error('Get deployments error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error getting deployments'
    });
  }
});

// @route   GET /api/admin/deployments/:id
// @desc    Get single deployment by ID
// @access  Private (Admin)
router.get('/:id', [
  protect,
  requireAdmin
], async (req, res) => {
  try {
    const deployment = await Deployment.findByPk(req.params.id, {
      include: [
        {
          model: AdminUser,
          as: 'Creator',
          attributes: ['id', 'first_name', 'last_name', 'email']
        },
        {
          model: AdminUser,
          as: 'Updater',
          attributes: ['id', 'first_name', 'last_name', 'email']
        },
        {
          model: ServiceRequest,
          as: 'ServiceRequests',
          limit: 5,
          order: [['created_at', 'DESC']],
          attributes: ['id', 'ticket_number', 'title', 'status', 'priority', 'created_at']
        },
        {
          model: DeploymentUser,
          as: 'Users',
          limit: 10,
          order: [['last_login', 'DESC']],
          attributes: ['id', 'email', 'first_name', 'last_name', 'role', 'last_login', 'is_active']
        }
      ]
    });

    if (!deployment) {
      return res.status(404).json({ 
        success: false, 
        error: 'Deployment not found' 
      });
    }

    res.json({
      success: true,
      data: deployment
    });
  } catch (error) {
    logger.error('Get deployment error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error getting deployment'
    });
  }
});

// @route   POST /api/admin/deployments
// @desc    Create new deployment
// @access  Private (Admin)
router.post('/', [
  protect,
  requireAdmin,
  body('name').trim().isLength({ min: 1, max: 100 }).matches(/^[a-z0-9-]+$/i),
  body('display_name').trim().isLength({ min: 1, max: 200 }),
  body('contact_email').isEmail().normalizeEmail(),
  body('contact_name').trim().isLength({ min: 1, max: 100 }),
  body('database_name').trim().isLength({ min: 1, max: 63 }),
  body('organization').optional().trim().isLength({ max: 200 }),
  body('phone').optional().isLength({ min: 10, max: 15 }),
  body('subdomain').optional().matches(/^[a-z0-9-]+$/i).isLength({ min: 3, max: 50 }),
  body('domain').optional().isURL()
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

    const {
      name,
      display_name,
      description,
      contact_email,
      contact_name,
      database_name,
      organization,
      phone,
      subdomain,
      domain,
      configuration,
      limits
    } = req.body;

    // Check if deployment name already exists
    const existingDeployment = await Deployment.findOne({ 
      where: { 
        [Op.or]: [
          { name },
          { database_name },
          ...(subdomain ? [{ subdomain }] : []),
          ...(domain ? [{ domain }] : [])
        ]
      }
    });

    if (existingDeployment) {
      return res.status(400).json({ 
        success: false, 
        error: 'Deployment with this name, database name, subdomain, or domain already exists' 
      });
    }

    // Create deployment
    const deployment = await Deployment.create({
      name,
      display_name,
      description,
      contact_email,
      contact_name,
      database_name,
      organization,
      phone,
      subdomain,
      domain,
      configuration: configuration || {},
      limits: limits || {
        max_users: 50,
        max_players: 100,
        max_storage_mb: 1000,
        max_teams: 1
      },
      created_by: req.adminUser.id
    });

    // Load the created deployment with associations
    const createdDeployment = await Deployment.findByPk(deployment.id, {
      include: [
        {
          model: AdminUser,
          as: 'Creator',
          attributes: ['id', 'first_name', 'last_name', 'email']
        }
      ]
    });

    res.status(201).json({
      success: true,
      data: createdDeployment
    });
  } catch (error) {
    logger.error('Create deployment error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error creating deployment'
    });
  }
});

// @route   PUT /api/admin/deployments/:id
// @desc    Update deployment
// @access  Private (Admin)
router.put('/:id', [
  protect,
  requireAdmin,
  body('display_name').optional().trim().isLength({ min: 1, max: 200 }),
  body('contact_email').optional().isEmail().normalizeEmail(),
  body('contact_name').optional().trim().isLength({ min: 1, max: 100 }),
  body('organization').optional().trim().isLength({ max: 200 }),
  body('phone').optional().isLength({ min: 10, max: 15 }),
  body('status').optional().isIn(['active', 'inactive', 'suspended', 'pending_setup', 'maintenance']),
  body('subdomain').optional().matches(/^[a-z0-9-]+$/i).isLength({ min: 3, max: 50 }),
  body('domain').optional().isURL()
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

    const deployment = await Deployment.findByPk(req.params.id);
    if (!deployment) {
      return res.status(404).json({ 
        success: false, 
        error: 'Deployment not found' 
      });
    }

    const {
      display_name,
      description,
      contact_email,
      contact_name,
      organization,
      phone,
      status,
      subdomain,
      domain,
      configuration,
      limits
    } = req.body;

    // Check for conflicts with subdomain/domain if they're being changed
    if (subdomain && subdomain !== deployment.subdomain) {
      const existingSubdomain = await Deployment.findOne({ 
        where: { subdomain, id: { [Op.ne]: deployment.id } }
      });
      if (existingSubdomain) {
        return res.status(400).json({ 
          success: false, 
          error: 'Subdomain already exists' 
        });
      }
    }

    if (domain && domain !== deployment.domain) {
      const existingDomain = await Deployment.findOne({ 
        where: { domain, id: { [Op.ne]: deployment.id } }
      });
      if (existingDomain) {
        return res.status(400).json({ 
          success: false, 
          error: 'Domain already exists' 
        });
      }
    }

    // Update deployment
    const updateData = {
      updated_by: req.adminUser.id
    };

    if (display_name !== undefined) updateData.display_name = display_name;
    if (description !== undefined) updateData.description = description;
    if (contact_email !== undefined) updateData.contact_email = contact_email;
    if (contact_name !== undefined) updateData.contact_name = contact_name;
    if (organization !== undefined) updateData.organization = organization;
    if (phone !== undefined) updateData.phone = phone;
    if (status !== undefined) updateData.status = status;
    if (subdomain !== undefined) updateData.subdomain = subdomain;
    if (domain !== undefined) updateData.domain = domain;
    if (configuration !== undefined) updateData.configuration = configuration;
    if (limits !== undefined) updateData.limits = limits;

    // Set deployment date when status changes to active
    if (status === 'active' && deployment.status !== 'active') {
      updateData.deployment_date = new Date();
    }

    await deployment.update(updateData);

    // Load updated deployment with associations
    const updatedDeployment = await Deployment.findByPk(deployment.id, {
      include: [
        {
          model: AdminUser,
          as: 'Creator',
          attributes: ['id', 'first_name', 'last_name', 'email']
        },
        {
          model: AdminUser,
          as: 'Updater',
          attributes: ['id', 'first_name', 'last_name', 'email']
        }
      ]
    });

    res.json({
      success: true,
      data: updatedDeployment
    });
  } catch (error) {
    logger.error('Update deployment error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error updating deployment'
    });
  }
});

// @route   DELETE /api/admin/deployments/:id
// @desc    Delete deployment
// @access  Private (Admin)
router.delete('/:id', [
  protect,
  requireAdmin
], async (req, res) => {
  try {
    const deployment = await Deployment.findByPk(req.params.id);
    if (!deployment) {
      return res.status(404).json({ 
        success: false, 
        error: 'Deployment not found' 
      });
    }

    // Check if deployment has active service requests
    const activeRequests = await ServiceRequest.count({
      where: {
        deployment_id: deployment.id,
        status: ['open', 'in_progress', 'pending_customer', 'pending_deployment']
      }
    });

    if (activeRequests > 0) {
      return res.status(400).json({ 
        success: false, 
        error: `Cannot delete deployment with ${activeRequests} active service request(s)` 
      });
    }

    await deployment.destroy();

    res.json({
      success: true,
      message: 'Deployment deleted successfully'
    });
  } catch (error) {
    logger.error('Delete deployment error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error deleting deployment'
    });
  }
});

// @route   GET /api/admin/deployments/:id/health
// @desc    Check deployment health (comprehensive check for all tenant services)
// @access  Private (Admin)
router.get('/:id/health', [
  protect,
  requireAdmin,
  query('checkBackend').optional().isBoolean(),
  query('checkFrontend').optional().isBoolean(),
  query('checkDatabase').optional().isBoolean(),
  query('includeStats').optional().isBoolean()
], async (req, res) => {
  try {
    const deployment = await Deployment.findByPk(req.params.id);
    if (!deployment) {
      return res.status(404).json({
        success: false,
        error: 'Deployment not found'
      });
    }

    // Parse query options (default all checks to true)
    const options = {
      checkBackend: req.query.checkBackend !== 'false',
      checkFrontend: req.query.checkFrontend !== 'false',
      checkDatabase: req.query.checkDatabase !== 'false',
      includeStats: req.query.includeStats !== 'false'
    };

    // Perform comprehensive health check using healthChecker service
    const healthResult = await healthChecker.checkTenantHealth(deployment, options);

    // Map overall status to legacy status for backwards compatibility
    const legacyStatus = healthChecker.mapToLegacyStatus(healthResult.overall_status);

    // Build legacy-compatible details object
    const healthDetails = {
      database_connected: healthResult.services.database?.connected || false,
      checked_at: healthResult.checked_at,
      total_check_time_ms: healthResult.total_check_time
    };

    // Include database stats if available
    if (healthResult.services.database?.stats) {
      healthDetails.active_users = healthResult.services.database.stats.active_users || 0;
      healthDetails.total_teams = healthResult.services.database.stats.total_teams || 0;
      healthDetails.total_players = healthResult.services.database.stats.total_players || 0;
      healthDetails.last_user_activity = healthResult.services.database.stats.last_user_activity;
    }

    // Include service-specific health info
    healthDetails.services = healthResult.services;

    // Update deployment health status
    try {
      const updateData = {
        health_status: legacyStatus
      };

      // Update last_activity if we have database stats
      if (healthResult.services.database?.stats?.last_user_activity) {
        updateData.last_activity = healthResult.services.database.stats.last_user_activity;
      }

      await deployment.update(updateData);
    } catch (updateError) {
      // Non-critical error, log but don't fail the request
      logger.error('Failed to update deployment health status:', updateError);
    }

    res.json({
      success: true,
      data: {
        deployment_id: deployment.id,
        deployment_name: deployment.name,
        health_status: legacyStatus,
        overall_status: healthResult.overall_status,
        details: healthDetails
      }
    });
  } catch (error) {
    logger.error('Deployment health check error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error checking deployment health'
    });
  }
});

// @route   GET /api/admin/deployments/stats/overview
// @desc    Get deployment statistics overview
// @access  Private (Admin)
router.get('/stats/overview', [
  protect,
  requireAdmin
], async (req, res) => {
  try {
    const [deploymentStats] = await Deployment.sequelize.query(`
      SELECT 
        COUNT(*) as total_deployments,
        COUNT(CASE WHEN status = 'active' THEN 1 END) as active_deployments,
        COUNT(CASE WHEN status = 'pending_setup' THEN 1 END) as pending_deployments,
        COUNT(CASE WHEN status = 'inactive' THEN 1 END) as inactive_deployments,
        COUNT(CASE WHEN status = 'suspended' THEN 1 END) as suspended_deployments,
        COUNT(CASE WHEN health_status = 'healthy' THEN 1 END) as healthy_deployments,
        COUNT(CASE WHEN health_status = 'warning' THEN 1 END) as warning_deployments,
        COUNT(CASE WHEN health_status = 'critical' THEN 1 END) as critical_deployments,
        AVG(CASE WHEN deployment_date IS NOT NULL THEN EXTRACT(EPOCH FROM (NOW() - deployment_date))/86400 END) as avg_deployment_age_days
      FROM deployments
    `);

    const [userStats] = await DeploymentUser.sequelize.query(`
      SELECT 
        COUNT(*) as total_users,
        COUNT(CASE WHEN is_active = true THEN 1 END) as active_users,
        COUNT(CASE WHEN last_login > NOW() - INTERVAL '30 days' THEN 1 END) as active_last_30_days,
        COUNT(CASE WHEN last_login > NOW() - INTERVAL '7 days' THEN 1 END) as active_last_7_days
      FROM deployment_users
    `);

    const [requestStats] = await ServiceRequest.sequelize.query(`
      SELECT 
        COUNT(*) as total_requests,
        COUNT(CASE WHEN status IN ('open', 'in_progress', 'pending_customer', 'pending_deployment') THEN 1 END) as open_requests,
        COUNT(CASE WHEN status = 'resolved' THEN 1 END) as resolved_requests,
        COUNT(CASE WHEN sla_due_date < NOW() AND status IN ('open', 'in_progress', 'pending_customer', 'pending_deployment') THEN 1 END) as overdue_requests,
        COUNT(CASE WHEN priority IN ('urgent', 'critical') AND status IN ('open', 'in_progress') THEN 1 END) as high_priority_open
      FROM service_requests
    `);

    res.json({
      success: true,
      data: {
        deployments: deploymentStats[0],
        users: userStats[0],
        service_requests: requestStats[0],
        generated_at: new Date()
      }
    });
  } catch (error) {
    logger.error('Get deployment stats error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error getting deployment statistics'
    });
  }
});

// @route   POST /api/admin/deployments/:id/update
// @desc    Update/restart a tenant deployment
// @access  Private (Admin)
router.post('/:id/update', [
  protect,
  requireAdmin,
  body('restartServices').optional().isBoolean(),
  body('runMigrations').optional().isBoolean()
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

    const { restartServices = true, runMigrations = false } = req.body;

    // Call deployment controller to update the tenant
    const updateResult = await deploymentController.updateTenant({
      deploymentId: req.params.id,
      adminUser: req.adminUser,
      updates: {}
    }, {
      restartServices,
      runMigrations
    });

    res.json({
      success: true,
      data: updateResult
    });

  } catch (error) {
    logger.error('Update deployment error:', error);

    // Handle specific error types
    if (error.message === 'Deployment not found') {
      return res.status(404).json({
        success: false,
        error: 'Deployment not found'
      });
    }

    if (error.message.includes('cannot be updated')) {
      return res.status(400).json({
        success: false,
        error: error.message
      });
    }

    if (error.message.includes('already being processed')) {
      return res.status(409).json({
        success: false,
        error: error.message
      });
    }

    res.status(500).json({
      success: false,
      error: error.message || 'Server error updating deployment'
    });
  }
});

// @route   POST /api/admin/deployments/:id/destroy
// @desc    Destroy a tenant deployment
// @access  Private (Admin)
router.post('/:id/destroy', [
  protect,
  requireAdmin,
  body('removeVolumes').optional().isBoolean(),
  body('force').optional().isBoolean(),
  body('backupFirst').optional().isBoolean()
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

    const { removeVolumes = true, force = false, backupFirst = true } = req.body;

    // Call deployment controller to destroy the tenant
    const destroyResult = await deploymentController.destroyTenant({
      deploymentId: req.params.id,
      adminUser: req.adminUser
    }, {
      removeVolumes,
      force,
      backupFirst
    });

    res.json({
      success: true,
      data: destroyResult
    });

  } catch (error) {
    logger.error('Destroy deployment error:', error);

    // Handle specific error types
    if (error.message === 'Deployment not found') {
      return res.status(404).json({
        success: false,
        error: 'Deployment not found'
      });
    }

    if (error.message.includes('cannot be destroyed')) {
      return res.status(400).json({
        success: false,
        error: error.message
      });
    }

    if (error.message.includes('already being processed')) {
      return res.status(409).json({
        success: false,
        error: error.message
      });
    }

    res.status(500).json({
      success: false,
      error: error.message || 'Server error destroying deployment'
    });
  }
});

// @route   POST /api/admin/deployments/provision
// @desc    Provision a new tenant deployment
// @access  Private (Admin)
router.post('/provision', [
  protect,
  requireAdmin,
  body('tenant_slug')
    .trim()
    .isLength({ min: 3, max: 50 })
    .matches(/^[a-z0-9-]+$/)
    .withMessage('Tenant slug must be lowercase alphanumeric with hyphens only'),
  body('display_name')
    .optional()
    .trim()
    .isLength({ min: 1, max: 200 }),
  body('contact_email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Valid email is required'),
  body('contact_name')
    .trim()
    .isLength({ min: 1, max: 100 })
    .withMessage('Contact name is required'),
  body('organization')
    .optional()
    .trim()
    .isLength({ max: 200 }),
  body('phone')
    .optional()
    .isLength({ min: 10, max: 15 }),
  body('subdomain')
    .optional()
    .matches(/^[a-z0-9-]+$/i)
    .isLength({ min: 3, max: 50 }),
  body('domain')
    .optional()
    .isURL(),
  body('server_host')
    .optional()
    .trim()
    .isLength({ max: 255 })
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

    const {
      tenant_slug,
      display_name,
      contact_email,
      contact_name,
      organization,
      phone,
      subdomain,
      domain,
      server_host,
      configuration,
      limits
    } = req.body;

    // Check if deployment with this slug already exists
    const existingDeployment = await Deployment.findOne({
      where: {
        [Op.or]: [
          { name: tenant_slug },
          { database_name: `${tenant_slug}_db` },
          ...(subdomain ? [{ subdomain }] : []),
          ...(domain ? [{ domain }] : [])
        ]
      }
    });

    if (existingDeployment) {
      return res.status(400).json({
        success: false,
        error: 'Deployment with this tenant slug, subdomain, or domain already exists'
      });
    }

    // Create the deployment record
    const deployment = await Deployment.create({
      name: tenant_slug,
      display_name: display_name || tenant_slug,
      description: `Tenant deployment for ${organization || tenant_slug}`,
      contact_email,
      contact_name,
      database_name: `${tenant_slug}_db`,
      organization,
      phone,
      subdomain: subdomain || tenant_slug,
      domain,
      status: 'pending_setup',
      configuration: configuration || {},
      limits: limits || {
        max_users: 50,
        max_players: 100,
        max_storage_mb: 1000,
        max_teams: 1
      },
      created_by: req.adminUser.id
    });

    // Provision the tenant infrastructure
    const provisionResult = await deploymentController.provisionTenant({
      deploymentId: deployment.id,
      adminUser: req.adminUser
    }, {
      serverHost: server_host
    });

    // Load the created deployment with associations
    const provisionedDeployment = await Deployment.findByPk(deployment.id, {
      include: [
        {
          model: AdminUser,
          as: 'Creator',
          attributes: ['id', 'first_name', 'last_name', 'email']
        }
      ]
    });

    res.status(201).json({
      success: true,
      data: {
        deployment: provisionedDeployment,
        provision_result: {
          tenant_slug: provisionResult.tenant_slug,
          status: provisionResult.status,
          services: provisionResult.services,
          provisioned_at: provisionResult.provisioned_at
        }
      }
    });

  } catch (error) {
    logger.error('Provision deployment error:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Server error provisioning deployment'
    });
  }
});

module.exports = router;
