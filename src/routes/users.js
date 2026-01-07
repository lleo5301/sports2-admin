const express = require('express');
const { query, validationResult } = require('express-validator');
const { Op } = require('sequelize');
const { DeploymentUser, Deployment } = require('../models');
const { protect, requireAdmin } = require('../middleware/adminAuth');
const { getTenantConnection } = require('../config/database');
const logger = require('../utils/logger');

const router = express.Router();

// @route   GET /api/admin/users
// @desc    Get users across all deployments with filtering and pagination
// @access  Private (Admin)
router.get('/', [
  protect,
  requireAdmin,
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('deployment_id').optional().isInt(),
  query('role').optional(),
  query('is_active').optional().isBoolean(),
  query('search').optional().isLength({ min: 1, max: 100 }),
  query('last_login_days').optional().isInt({ min: 0 })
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
    const { deployment_id, role, is_active, search, last_login_days } = req.query;

    // Build where clause
    const where = {};
    if (deployment_id) where.deployment_id = deployment_id;
    if (role) where.role = role;
    if (is_active !== undefined) where.is_active = is_active === 'true';
    
    if (last_login_days) {
      const daysAgo = new Date();
      daysAgo.setDate(daysAgo.getDate() - parseInt(last_login_days));
      where.last_login = { [Op.gte]: daysAgo };
    }

    if (search) {
      where[Op.or] = [
        { email: { [Op.iLike]: `%${search}%` } },
        { first_name: { [Op.iLike]: `%${search}%` } },
        { last_name: { [Op.iLike]: `%${search}%` } },
        { team_name: { [Op.iLike]: `%${search}%` } }
      ];
    }

    const { count, rows: users } = await DeploymentUser.findAndCountAll({
      where,
      include: [
        {
          model: Deployment,
          as: 'Deployment',
          attributes: ['id', 'name', 'display_name', 'status']
        }
      ],
      order: [['last_login', 'DESC NULLS LAST']],
      limit,
      offset
    });

    // Add computed fields
    const enrichedUsers = users.map(user => {
      const userData = user.toJSON();
      return {
        ...userData,
        days_since_last_login: user.getDaysSinceLastLogin(),
        full_name: user.getFullName()
      };
    });

    res.json({
      success: true,
      data: {
        users: enrichedUsers,
        pagination: {
          current_page: page,
          total_pages: Math.ceil(count / limit),
          total_items: count,
          items_per_page: limit
        }
      }
    });
  } catch (error) {
    logger.error('Get users error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error getting users'
    });
  }
});

// @route   GET /api/admin/users/:deploymentId
// @desc    Get users for a specific deployment
// @access  Private (Admin)
router.get('/:deploymentId', [
  protect,
  requireAdmin,
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('role').optional(),
  query('is_active').optional().isBoolean(),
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

    const deploymentId = parseInt(req.params.deploymentId);
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;
    const { role, is_active, search } = req.query;

    // Verify deployment exists
    const deployment = await Deployment.findByPk(deploymentId);
    if (!deployment) {
      return res.status(404).json({ 
        success: false, 
        error: 'Deployment not found' 
      });
    }

    // Build where clause
    const where = { deployment_id: deploymentId };
    if (role) where.role = role;
    if (is_active !== undefined) where.is_active = is_active === 'true';

    if (search) {
      where[Op.or] = [
        { email: { [Op.iLike]: `%${search}%` } },
        { first_name: { [Op.iLike]: `%${search}%` } },
        { last_name: { [Op.iLike]: `%${search}%` } },
        { team_name: { [Op.iLike]: `%${search}%` } }
      ];
    }

    const { count, rows: users } = await DeploymentUser.findAndCountAll({
      where,
      order: [['last_login', 'DESC NULLS LAST']],
      limit,
      offset
    });

    // Add computed fields
    const enrichedUsers = users.map(user => {
      const userData = user.toJSON();
      return {
        ...userData,
        days_since_last_login: user.getDaysSinceLastLogin(),
        full_name: user.getFullName()
      };
    });

    res.json({
      success: true,
      data: {
        deployment: {
          id: deployment.id,
          name: deployment.name,
          display_name: deployment.display_name,
          status: deployment.status
        },
        users: enrichedUsers,
        pagination: {
          current_page: page,
          total_pages: Math.ceil(count / limit),
          total_items: count,
          items_per_page: limit
        }
      }
    });
  } catch (error) {
    logger.error('Get deployment users error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error getting deployment users'
    });
  }
});

// @route   POST /api/admin/users/sync/:deploymentId
// @desc    Sync users from deployment database
// @access  Private (Admin)
router.post('/sync/:deploymentId', [
  protect,
  requireAdmin
], async (req, res) => {
  try {
    const deploymentId = parseInt(req.params.deploymentId);

    // Get deployment
    const deployment = await Deployment.findByPk(deploymentId);
    if (!deployment) {
      return res.status(404).json({ 
        success: false, 
        error: 'Deployment not found' 
      });
    }

    if (deployment.status !== 'active') {
      return res.status(400).json({ 
        success: false, 
        error: 'Cannot sync users from inactive deployment' 
      });
    }

    let syncedCount = 0;
    let errorCount = 0;
    const errors = [];

    try {
      // Get tenant database connection
      const tenantConnection = getTenantConnection(deployment);

      // Fetch users from tenant database
      const [tenantUsers] = await tenantConnection.query(`
        SELECT 
          u.id as user_id,
          u.email,
          u.first_name,
          u.last_name,
          u.role,
          u.is_active,
          u.last_login,
          u.phone,
          u.avatar_url,
          u.oauth_provider,
          u.team_id,
          t.name as team_name,
          u.created_at,
          u.updated_at
        FROM users u
        LEFT JOIN teams t ON u.team_id = t.id
        ORDER BY u.id
      `);

      // Sync each user
      for (const tenantUser of tenantUsers) {
        try {
          await DeploymentUser.upsert({
            deployment_id: deploymentId,
            user_id: tenantUser.user_id,
            email: tenantUser.email,
            first_name: tenantUser.first_name,
            last_name: tenantUser.last_name,
            role: tenantUser.role,
            is_active: tenantUser.is_active,
            last_login: tenantUser.last_login,
            team_id: tenantUser.team_id,
            team_name: tenantUser.team_name,
            phone: tenantUser.phone,
            avatar_url: tenantUser.avatar_url,
            oauth_provider: tenantUser.oauth_provider,
            metadata: {
              synced_from_tenant: true,
              tenant_created_at: tenantUser.created_at,
              tenant_updated_at: tenantUser.updated_at
            },
            synced_at: new Date(),
            sync_status: 'synced'
          }, {
            conflictFields: ['user_id', 'deployment_id']
          });

          syncedCount++;
        } catch (userError) {
          logger.error('Error syncing user:', { user_id: tenantUser.user_id, error: userError });
          errors.push({
            user_id: tenantUser.user_id,
            email: tenantUser.email,
            error: userError.message
          });
          errorCount++;
        }
      }

      // Update deployment last activity
      await deployment.updateLastActivity();

    } catch (dbError) {
      logger.error('Database connection error for deployment:', { deployment_name: deployment.name, error: dbError });
      return res.status(500).json({
        success: false,
        error: 'Failed to connect to deployment database',
        details: dbError.message
      });
    }

    res.json({
      success: true,
      data: {
        deployment_id: deploymentId,
        deployment_name: deployment.name,
        synced_users: syncedCount,
        errors: errorCount,
        error_details: errors,
        synced_at: new Date()
      },
      message: `Successfully synced ${syncedCount} users${errorCount > 0 ? ` with ${errorCount} errors` : ''}`
    });

  } catch (error) {
    logger.error('Sync users error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error syncing users'
    });
  }
});

// @route   POST /api/admin/users/sync-all
// @desc    Sync users from all active deployments
// @access  Private (Admin)
router.post('/sync-all', [
  protect,
  requireAdmin
], async (req, res) => {
  try {
    const activeDeployments = await Deployment.findAll({
      where: { status: 'active' }
    });

    if (activeDeployments.length === 0) {
      return res.json({
        success: true,
        message: 'No active deployments to sync',
        data: { synced_deployments: 0, total_synced_users: 0 }
      });
    }

    let totalSyncedUsers = 0;
    let totalErrors = 0;
    const deploymentResults = [];

    for (const deployment of activeDeployments) {
      try {
        // Get tenant database connection
        const tenantConnection = getTenantConnection(deployment);

        // Fetch users from tenant database
        const [tenantUsers] = await tenantConnection.query(`
          SELECT 
            u.id as user_id,
            u.email,
            u.first_name,
            u.last_name,
            u.role,
            u.is_active,
            u.last_login,
            u.phone,
            u.avatar_url,
            u.oauth_provider,
            u.team_id,
            t.name as team_name,
            u.created_at,
            u.updated_at
          FROM users u
          LEFT JOIN teams t ON u.team_id = t.id
          ORDER BY u.id
        `);

        let deploymentSyncedCount = 0;
        let deploymentErrorCount = 0;

        // Sync each user
        for (const tenantUser of tenantUsers) {
          try {
            await DeploymentUser.upsert({
              deployment_id: deployment.id,
              user_id: tenantUser.user_id,
              email: tenantUser.email,
              first_name: tenantUser.first_name,
              last_name: tenantUser.last_name,
              role: tenantUser.role,
              is_active: tenantUser.is_active,
              last_login: tenantUser.last_login,
              team_id: tenantUser.team_id,
              team_name: tenantUser.team_name,
              phone: tenantUser.phone,
              avatar_url: tenantUser.avatar_url,
              oauth_provider: tenantUser.oauth_provider,
              metadata: {
                synced_from_tenant: true,
                tenant_created_at: tenantUser.created_at,
                tenant_updated_at: tenantUser.updated_at
              },
              synced_at: new Date(),
              sync_status: 'synced'
            }, {
              conflictFields: ['user_id', 'deployment_id']
            });

            deploymentSyncedCount++;
          } catch (userError) {
            logger.error('Error syncing user from deployment:', { user_id: tenantUser.user_id, deployment_name: deployment.name, error: userError });
            deploymentErrorCount++;
          }
        }

        totalSyncedUsers += deploymentSyncedCount;
        totalErrors += deploymentErrorCount;

        deploymentResults.push({
          deployment_id: deployment.id,
          deployment_name: deployment.name,
          synced_users: deploymentSyncedCount,
          errors: deploymentErrorCount,
          status: 'completed'
        });

        // Update deployment last activity
        await deployment.updateLastActivity();

      } catch (deploymentError) {
        logger.error('Error syncing deployment:', { deployment_name: deployment.name, error: deploymentError });
        deploymentResults.push({
          deployment_id: deployment.id,
          deployment_name: deployment.name,
          synced_users: 0,
          errors: 1,
          status: 'failed',
          error: deploymentError.message
        });
        totalErrors++;
      }
    }

    res.json({
      success: true,
      data: {
        synced_deployments: activeDeployments.length,
        total_synced_users: totalSyncedUsers,
        total_errors: totalErrors,
        deployment_results: deploymentResults,
        synced_at: new Date()
      },
      message: `Sync completed for ${activeDeployments.length} deployments. ${totalSyncedUsers} users synced${totalErrors > 0 ? ` with ${totalErrors} errors` : ''}`
    });

  } catch (error) {
    logger.error('Sync all users error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error syncing users from all deployments'
    });
  }
});

// @route   GET /api/admin/users/stats/overview
// @desc    Get user statistics overview
// @access  Private (Admin)
router.get('/stats/overview', [
  protect,
  requireAdmin
], async (req, res) => {
  try {
    const [stats] = await DeploymentUser.sequelize.query(`
      SELECT 
        COUNT(*) as total_users,
        COUNT(CASE WHEN is_active = true THEN 1 END) as active_users,
        COUNT(CASE WHEN is_active = false THEN 1 END) as inactive_users,
        COUNT(CASE WHEN last_login > NOW() - INTERVAL '24 hours' THEN 1 END) as active_last_24h,
        COUNT(CASE WHEN last_login > NOW() - INTERVAL '7 days' THEN 1 END) as active_last_7_days,
        COUNT(CASE WHEN last_login > NOW() - INTERVAL '30 days' THEN 1 END) as active_last_30_days,
        COUNT(CASE WHEN role = 'head_coach' THEN 1 END) as head_coaches,
        COUNT(CASE WHEN role = 'assistant_coach' THEN 1 END) as assistant_coaches,
        COUNT(CASE WHEN oauth_provider != 'local' THEN 1 END) as oauth_users,
        COUNT(CASE WHEN sync_status = 'error' THEN 1 END) as sync_errors
      FROM deployment_users
    `);

    const [deploymentStats] = await DeploymentUser.sequelize.query(`
      SELECT 
        d.id as deployment_id,
        d.name as deployment_name,
        d.display_name,
        COUNT(du.*) as total_users,
        COUNT(CASE WHEN du.is_active = true THEN 1 END) as active_users,
        COUNT(CASE WHEN du.last_login > NOW() - INTERVAL '30 days' THEN 1 END) as active_last_30_days,
        MAX(du.last_login) as most_recent_login,
        MAX(du.synced_at) as last_sync
      FROM deployments d
      LEFT JOIN deployment_users du ON d.id = du.deployment_id
      WHERE d.status = 'active'
      GROUP BY d.id, d.name, d.display_name
      ORDER BY total_users DESC
    `);

    const [roleStats] = await DeploymentUser.sequelize.query(`
      SELECT 
        role,
        COUNT(*) as total_count,
        COUNT(CASE WHEN is_active = true THEN 1 END) as active_count,
        COUNT(CASE WHEN last_login > NOW() - INTERVAL '30 days' THEN 1 END) as active_last_30_days
      FROM deployment_users
      GROUP BY role
      ORDER BY total_count DESC
    `);

    res.json({
      success: true,
      data: {
        overview: stats[0],
        by_deployment: deploymentStats,
        by_role: roleStats,
        generated_at: new Date()
      }
    });
  } catch (error) {
    logger.error('Get user stats error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error getting user statistics'
    });
  }
});

module.exports = router;
