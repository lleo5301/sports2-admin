const express = require('express');
const { body, validationResult, query } = require('express-validator');
const { Op } = require('sequelize');
const { ServiceRequest, Deployment, AdminUser } = require('../models');
const { protect, requireAdmin } = require('../middleware/adminAuth');
const logger = require('../utils/logger');

const router = express.Router();

// @route   GET /api/admin/service-requests
// @desc    Get all service requests with filtering and pagination
// @access  Private (Admin)
router.get('/', [
  protect,
  requireAdmin,
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('status').optional().isIn(['open', 'in_progress', 'pending_customer', 'pending_deployment', 'resolved', 'closed', 'cancelled', 'escalated']),
  query('priority').optional().isIn(['low', 'medium', 'high', 'urgent', 'critical']),
  query('request_type').optional(),
  query('assigned_to').optional().isInt(),
  query('deployment_id').optional().isInt(),
  query('search').optional().isLength({ min: 1, max: 100 }),
  query('overdue').optional().isBoolean()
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
    const { status, priority, request_type, assigned_to, deployment_id, search, overdue } = req.query;

    // Build where clause
    const where = {};
    if (status) where.status = status;
    if (priority) where.priority = priority;
    if (request_type) where.request_type = request_type;
    if (assigned_to) where.assigned_to = assigned_to;
    if (deployment_id) where.deployment_id = deployment_id;
    
    if (overdue === 'true') {
      where.sla_due_date = { [Op.lt]: new Date() };
      where.status = { [Op.in]: ['open', 'in_progress', 'pending_customer', 'pending_deployment'] };
    }

    if (search) {
      where[Op.or] = [
        { ticket_number: { [Op.iLike]: `%${search}%` } },
        { title: { [Op.iLike]: `%${search}%` } },
        { requester_name: { [Op.iLike]: `%${search}%` } },
        { requester_email: { [Op.iLike]: `%${search}%` } }
      ];
    }

    const { count, rows: serviceRequests } = await ServiceRequest.findAndCountAll({
      where,
      include: [
        {
          model: Deployment,
          as: 'Deployment',
          attributes: ['id', 'name', 'display_name', 'status']
        },
        {
          model: AdminUser,
          as: 'AssignedTo',
          attributes: ['id', 'first_name', 'last_name', 'email']
        }
      ],
      order: [
        ['priority', 'DESC'], // Critical/Urgent first
        ['created_at', 'DESC']
      ],
      limit,
      offset
    });

    // Add computed fields
    const enrichedRequests = serviceRequests.map(request => {
      const requestData = request.toJSON();
      return {
        ...requestData,
        is_overdue: request.isOverdue(),
        days_open: request.getDaysOpen()
      };
    });

    res.json({
      success: true,
      data: {
        service_requests: enrichedRequests,
        pagination: {
          current_page: page,
          total_pages: Math.ceil(count / limit),
          total_items: count,
          items_per_page: limit
        }
      }
    });
  } catch (error) {
    logger.error('Get service requests error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error getting service requests'
    });
  }
});

// @route   GET /api/admin/service-requests/:id
// @desc    Get single service request by ID
// @access  Private (Admin)
router.get('/:id', [
  protect,
  requireAdmin
], async (req, res) => {
  try {
    const serviceRequest = await ServiceRequest.findByPk(req.params.id, {
      include: [
        {
          model: Deployment,
          as: 'Deployment',
          attributes: ['id', 'name', 'display_name', 'status', 'contact_email', 'contact_name']
        },
        {
          model: AdminUser,
          as: 'AssignedTo',
          attributes: ['id', 'first_name', 'last_name', 'email', 'role']
        }
      ]
    });

    if (!serviceRequest) {
      return res.status(404).json({ 
        success: false, 
        error: 'Service request not found' 
      });
    }

    const requestData = serviceRequest.toJSON();
    const enrichedRequest = {
      ...requestData,
      is_overdue: serviceRequest.isOverdue(),
      days_open: serviceRequest.getDaysOpen()
    };

    res.json({
      success: true,
      data: enrichedRequest
    });
  } catch (error) {
    logger.error('Get service request error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error getting service request'
    });
  }
});

// @route   POST /api/admin/service-requests
// @desc    Create new service request
// @access  Public (for receiving requests from deployments)
router.post('/', [
  body('title').trim().isLength({ min: 1, max: 200 }),
  body('description').trim().isLength({ min: 1 }),
  body('requester_name').trim().isLength({ min: 1, max: 100 }),
  body('requester_email').isEmail().normalizeEmail(),
  body('request_type').isIn([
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
  ]),
  body('priority').optional().isIn(['low', 'medium', 'high', 'urgent', 'critical']),
  body('deployment_id').optional().isInt(),
  body('requester_phone').optional().isLength({ min: 10, max: 15 }),
  body('requester_role').optional().trim().isLength({ max: 100 })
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
      title,
      description,
      requester_name,
      requester_email,
      requester_phone,
      requester_role,
      request_type,
      priority,
      deployment_id,
      tags
    } = req.body;

    // Validate deployment if provided
    if (deployment_id) {
      const deployment = await Deployment.findByPk(deployment_id);
      if (!deployment) {
        return res.status(400).json({ 
          success: false, 
          error: 'Invalid deployment ID' 
        });
      }
    }

    // Auto-assign based on request type and availability
    let assigned_to = null;
    if (process.env.AUTO_ASSIGN_SUPPORT === 'true') {
      // Find available support staff (this is a simple round-robin, you could make it more sophisticated)
      const availableAdmins = await AdminUser.findAll({
        where: { 
          is_active: true,
          role: { [Op.in]: ['admin', 'support'] }
        },
        order: [['last_login', 'ASC']]
      });
      
      if (availableAdmins.length > 0) {
        assigned_to = availableAdmins[0].id;
      }
    }

    // Create service request
    const serviceRequest = await ServiceRequest.create({
      title,
      description,
      requester_name,
      requester_email,
      requester_phone,
      requester_role,
      request_type,
      priority: priority || process.env.DEFAULT_PRIORITY || 'medium',
      deployment_id,
      assigned_to,
      tags: tags || []
    });

    // Load the created request with associations
    const createdRequest = await ServiceRequest.findByPk(serviceRequest.id, {
      include: [
        {
          model: Deployment,
          as: 'Deployment',
          attributes: ['id', 'name', 'display_name']
        },
        {
          model: AdminUser,
          as: 'AssignedTo',
          attributes: ['id', 'first_name', 'last_name', 'email']
        }
      ]
    });

    res.status(201).json({
      success: true,
      data: {
        ...createdRequest.toJSON(),
        ticket_number: createdRequest.ticket_number
      }
    });
  } catch (error) {
    logger.error('Create service request error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error creating service request'
    });
  }
});

// @route   PUT /api/admin/service-requests/:id
// @desc    Update service request
// @access  Private (Admin)
router.put('/:id', [
  protect,
  requireAdmin,
  body('title').optional().trim().isLength({ min: 1, max: 200 }),
  body('description').optional().trim().isLength({ min: 1 }),
  body('status').optional().isIn(['open', 'in_progress', 'pending_customer', 'pending_deployment', 'resolved', 'closed', 'cancelled', 'escalated']),
  body('priority').optional().isIn(['low', 'medium', 'high', 'urgent', 'critical']),
  body('assigned_to').optional().isInt(),
  body('internal_notes').optional().trim(),
  body('customer_notes').optional().trim(),
  body('resolution').optional().trim(),
  body('estimated_hours').optional().isFloat({ min: 0 }),
  body('actual_hours').optional().isFloat({ min: 0 }),
  body('due_date').optional().isISO8601(),
  body('follow_up_required').optional().isBoolean(),
  body('follow_up_date').optional().isISO8601()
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

    const serviceRequest = await ServiceRequest.findByPk(req.params.id);
    if (!serviceRequest) {
      return res.status(404).json({ 
        success: false, 
        error: 'Service request not found' 
      });
    }

    const {
      title,
      description,
      status,
      priority,
      assigned_to,
      internal_notes,
      customer_notes,
      resolution,
      estimated_hours,
      actual_hours,
      due_date,
      follow_up_required,
      follow_up_date,
      tags
    } = req.body;

    // Validate assigned admin if provided
    if (assigned_to) {
      const adminUser = await AdminUser.findByPk(assigned_to);
      if (!adminUser || !adminUser.is_active) {
        return res.status(400).json({ 
          success: false, 
          error: 'Invalid or inactive admin user' 
        });
      }
    }

    // Build update data
    const updateData = {};
    if (title !== undefined) updateData.title = title;
    if (description !== undefined) updateData.description = description;
    if (status !== undefined) updateData.status = status;
    if (priority !== undefined) updateData.priority = priority;
    if (assigned_to !== undefined) updateData.assigned_to = assigned_to;
    if (internal_notes !== undefined) updateData.internal_notes = internal_notes;
    if (customer_notes !== undefined) updateData.customer_notes = customer_notes;
    if (resolution !== undefined) updateData.resolution = resolution;
    if (estimated_hours !== undefined) updateData.estimated_hours = estimated_hours;
    if (actual_hours !== undefined) updateData.actual_hours = actual_hours;
    if (due_date !== undefined) updateData.due_date = due_date;
    if (follow_up_required !== undefined) updateData.follow_up_required = follow_up_required;
    if (follow_up_date !== undefined) updateData.follow_up_date = follow_up_date;
    if (tags !== undefined) updateData.tags = tags;

    // Set timestamps based on status changes
    if (status === 'resolved' && serviceRequest.status !== 'resolved') {
      updateData.resolved_at = new Date();
    }
    if (status === 'closed' && serviceRequest.status !== 'closed') {
      updateData.closed_at = new Date();
    }

    // Set first response timestamp if assigning for the first time
    if (assigned_to && !serviceRequest.assigned_to && !serviceRequest.first_response_at) {
      updateData.first_response_at = new Date();
    }

    await serviceRequest.update(updateData);

    // Load updated request with associations
    const updatedRequest = await ServiceRequest.findByPk(serviceRequest.id, {
      include: [
        {
          model: Deployment,
          as: 'Deployment',
          attributes: ['id', 'name', 'display_name']
        },
        {
          model: AdminUser,
          as: 'AssignedTo',
          attributes: ['id', 'first_name', 'last_name', 'email']
        }
      ]
    });

    const requestData = updatedRequest.toJSON();
    const enrichedRequest = {
      ...requestData,
      is_overdue: updatedRequest.isOverdue(),
      days_open: updatedRequest.getDaysOpen()
    };

    res.json({
      success: true,
      data: enrichedRequest
    });
  } catch (error) {
    logger.error('Update service request error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error updating service request'
    });
  }
});

// @route   POST /api/admin/service-requests/:id/assign
// @desc    Assign service request to admin user
// @access  Private (Admin)
router.post('/:id/assign', [
  protect,
  requireAdmin,
  body('admin_id').isInt()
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

    const serviceRequest = await ServiceRequest.findByPk(req.params.id);
    if (!serviceRequest) {
      return res.status(404).json({ 
        success: false, 
        error: 'Service request not found' 
      });
    }

    const { admin_id } = req.body;

    // Validate admin user
    const adminUser = await AdminUser.findByPk(admin_id);
    if (!adminUser || !adminUser.is_active) {
      return res.status(400).json({ 
        success: false, 
        error: 'Invalid or inactive admin user' 
      });
    }

    await serviceRequest.assign(admin_id, req.adminUser.id);

    // Load updated request
    const updatedRequest = await ServiceRequest.findByPk(serviceRequest.id, {
      include: [
        {
          model: AdminUser,
          as: 'AssignedTo',
          attributes: ['id', 'first_name', 'last_name', 'email']
        }
      ]
    });

    res.json({
      success: true,
      data: updatedRequest,
      message: `Service request assigned to ${adminUser.getFullName()}`
    });
  } catch (error) {
    logger.error('Assign service request error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error assigning service request'
    });
  }
});

// @route   POST /api/admin/service-requests/:id/resolve
// @desc    Mark service request as resolved
// @access  Private (Admin)
router.post('/:id/resolve', [
  protect,
  requireAdmin,
  body('resolution').trim().isLength({ min: 1 })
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

    const serviceRequest = await ServiceRequest.findByPk(req.params.id);
    if (!serviceRequest) {
      return res.status(404).json({ 
        success: false, 
        error: 'Service request not found' 
      });
    }

    const { resolution } = req.body;

    await serviceRequest.markResolved(resolution, req.adminUser.id);

    // Load updated request
    const updatedRequest = await ServiceRequest.findByPk(serviceRequest.id, {
      include: [
        {
          model: Deployment,
          as: 'Deployment',
          attributes: ['id', 'name', 'display_name']
        },
        {
          model: AdminUser,
          as: 'AssignedTo',
          attributes: ['id', 'first_name', 'last_name', 'email']
        }
      ]
    });

    res.json({
      success: true,
      data: updatedRequest,
      message: 'Service request marked as resolved'
    });
  } catch (error) {
    logger.error('Resolve service request error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error resolving service request'
    });
  }
});

// @route   GET /api/admin/service-requests/stats/overview
// @desc    Get service request statistics
// @access  Private (Admin)
router.get('/stats/overview', [
  protect,
  requireAdmin
], async (req, res) => {
  try {
    const [stats] = await ServiceRequest.sequelize.query(`
      SELECT 
        COUNT(*) as total_requests,
        COUNT(CASE WHEN status = 'open' THEN 1 END) as open_requests,
        COUNT(CASE WHEN status = 'in_progress' THEN 1 END) as in_progress_requests,
        COUNT(CASE WHEN status = 'resolved' THEN 1 END) as resolved_requests,
        COUNT(CASE WHEN status = 'closed' THEN 1 END) as closed_requests,
        COUNT(CASE WHEN priority IN ('urgent', 'critical') AND status IN ('open', 'in_progress') THEN 1 END) as high_priority_open,
        COUNT(CASE WHEN sla_due_date < NOW() AND status IN ('open', 'in_progress', 'pending_customer', 'pending_deployment') THEN 1 END) as overdue_requests,
        COUNT(CASE WHEN created_at >= NOW() - INTERVAL '24 hours' THEN 1 END) as requests_last_24h,
        COUNT(CASE WHEN created_at >= NOW() - INTERVAL '7 days' THEN 1 END) as requests_last_7_days,
        AVG(CASE WHEN resolved_at IS NOT NULL THEN EXTRACT(EPOCH FROM (resolved_at - created_at))/3600 END) as avg_resolution_time_hours
      FROM service_requests
    `);

    const [typeStats] = await ServiceRequest.sequelize.query(`
      SELECT 
        request_type,
        COUNT(*) as count,
        COUNT(CASE WHEN status IN ('open', 'in_progress') THEN 1 END) as open_count
      FROM service_requests
      GROUP BY request_type
      ORDER BY count DESC
    `);

    const [priorityStats] = await ServiceRequest.sequelize.query(`
      SELECT 
        priority,
        COUNT(*) as count,
        COUNT(CASE WHEN status IN ('open', 'in_progress') THEN 1 END) as open_count
      FROM service_requests
      GROUP BY priority
      ORDER BY 
        CASE priority 
          WHEN 'critical' THEN 1
          WHEN 'urgent' THEN 2
          WHEN 'high' THEN 3
          WHEN 'medium' THEN 4
          WHEN 'low' THEN 5
        END
    `);

    res.json({
      success: true,
      data: {
        overview: stats[0],
        by_type: typeStats,
        by_priority: priorityStats,
        generated_at: new Date()
      }
    });
  } catch (error) {
    logger.error('Get service request stats error:', error);
    res.status(500).json({
      success: false,
      error: 'Server error getting service request statistics'
    });
  }
});

module.exports = router;
