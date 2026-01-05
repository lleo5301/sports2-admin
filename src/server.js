require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
require('express-async-errors');
const logger = require('./utils/logger');

// Import models and database connection
const { syncModels } = require('./models');

// Import routes
const authRoutes = require('./routes/auth');
const deploymentRoutes = require('./routes/deployments');
const serviceRequestRoutes = require('./routes/serviceRequests');
const userRoutes = require('./routes/users');

// Import middleware
const errorHandler = require('./middleware/errorHandler');

// Import jobs
const healthCheckJob = require('./jobs/healthCheckJob');

const app = express();
const PORT = process.env.PORT || 3001;

// Trust proxy for rate limiting behind reverse proxy
app.set('trust proxy', 1);

// Security middleware - adjusted for HTTP deployment
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https:", "http:"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      frameSrc: ["'none'"],
      upgradeInsecureRequests: null, // Explicitly disable for HTTP
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: false, // Disable for HTTP
  originAgentCluster: false, // Disable to avoid conflicts
}));

// CORS configuration
const corsOptions = {
  origin: function (origin, callback) {
    const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3000').split(',');
    
    // Allow requests with no origin (like mobile apps or Postman)
    if (!origin) return callback(null, true);
    
    if (allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  optionsSuccessStatus: 200
};

app.use(cors(corsOptions));

// Rate limiting
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 minutes
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100, // limit each IP to 100 requests per windowMs
  message: {
    success: false,
    error: 'Too many requests from this IP, please try again later.'
  },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use('/api/', limiter);

// Compression middleware
app.use(compression());

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Logging middleware
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
} else {
  app.use(morgan('combined'));
}

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'Sports2 Admin Dashboard API is running',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV,
    version: '1.0.0'
  });
});

// Serve static files from React build
app.use(express.static('public'));

// API routes
app.use('/api/admin/auth', authRoutes);
app.use('/api/admin/deployments', deploymentRoutes);
app.use('/api/admin/service-requests', serviceRequestRoutes);
app.use('/api/admin/users', userRoutes);

// Serve React app for all non-API routes
app.get('*', (req, res) => {
  // Don't serve React app for API routes
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found' });
  }
  res.sendFile('index.html', { root: 'public' });
});

// Public service request endpoint (for receiving requests from deployments)
app.use('/api/service-requests', serviceRequestRoutes);

// 404 handler for unknown routes
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    error: 'Route not found',
    path: req.originalUrl,
    method: req.method
  });
});

// Error handling middleware (must be last)
app.use(errorHandler);

// Graceful shutdown handler
const gracefulShutdown = async (signal) => {
  logger.info(`\n🛑 Received ${signal}. Starting graceful shutdown...`);

  // Stop health check job
  try {
    healthCheckJob.stopHealthChecks();
    logger.info('✅ Health check job stopped');
  } catch (healthCheckError) {
    logger.error('⚠️ Error stopping health check job:', healthCheckError);
  }

  // Close database connections
  const { closeAllTenantConnections, adminSequelize } = require('./config/database');

  try {
    await closeAllTenantConnections();
    logger.info('✅ All tenant database connections closed');

    await adminSequelize.close();
    logger.info('✅ Admin database connection closed');

    logger.info('✅ Graceful shutdown completed');
    process.exit(0);
  } catch (error) {
    logger.error('❌ Error during graceful shutdown:', error);
    process.exit(1);
  }
};

// Handle shutdown signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  logger.error('❌ Uncaught Exception:', error);
  gracefulShutdown('uncaughtException');
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('❌ Unhandled Rejection:', { promise, reason });
  gracefulShutdown('unhandledRejection');
});

// Database connection and server startup
const startServer = async () => {
  try {
    // Initialize database models
    await syncModels();
    
    // Start server
    const server = app.listen(PORT, () => {
      logger.info(`🚀 Sports2 Admin Dashboard API running on port ${PORT}`);
      logger.info(`📊 Environment: ${process.env.NODE_ENV}`);
      logger.info(`🔗 Health check: http://localhost:${PORT}/health`);
      logger.info(`📚 API Base URL: http://localhost:${PORT}/api/admin`);

      if (process.env.NODE_ENV === 'development') {
        logger.info('\n📋 Available Endpoints:');
        logger.info('  Authentication:');
        logger.info('    POST /api/admin/auth/login');
        logger.info('    POST /api/admin/auth/register');
        logger.info('    GET  /api/admin/auth/me');
        logger.info('  Deployments:');
        logger.info('    GET  /api/admin/deployments');
        logger.info('    POST /api/admin/deployments');
        logger.info('    GET  /api/admin/deployments/:id');
        logger.info('    PUT  /api/admin/deployments/:id');
        logger.info('  Service Requests:');
        logger.info('    GET  /api/admin/service-requests');
        logger.info('    POST /api/admin/service-requests');
        logger.info('    GET  /api/admin/service-requests/:id');
        logger.info('    PUT  /api/admin/service-requests/:id');
        logger.info('  Users:');
        logger.info('    GET  /api/admin/users');
        logger.info('    GET  /api/admin/users/:deploymentId');
        logger.info('    POST /api/admin/users/sync/:deploymentId');
        logger.info('  Public:');
        logger.info('    POST /api/service-requests (for receiving requests)');
      }

      // Start automated health checks
      if (process.env.ENABLE_HEALTH_CHECKS !== 'false') {
        try {
          const healthCheckResult = healthCheckJob.scheduleHealthChecks({
            runImmediately: false
          });
          logger.info(`\n${healthCheckResult.message}`);
        } catch (healthCheckError) {
          logger.error('Failed to start health check job:', healthCheckError);
        }
      }
    });

    // Handle server errors
    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        logger.error(`❌ Port ${PORT} is already in use`);
        process.exit(1);
      } else {
        logger.error('❌ Server error:', error);
        process.exit(1);
      }
    });

  } catch (error) {
    logger.error('❌ Unable to start server:', error);
    process.exit(1);
  }
};

// Start the server
startServer();
