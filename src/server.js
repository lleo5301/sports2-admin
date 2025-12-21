require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
require('express-async-errors');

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
  console.log(`\n🛑 Received ${signal}. Starting graceful shutdown...`);

  // Stop health check job
  try {
    healthCheckJob.stopHealthChecks();
    console.log('✅ Health check job stopped');
  } catch (healthCheckError) {
    console.error('⚠️ Error stopping health check job:', healthCheckError.message);
  }

  // Close database connections
  const { closeAllTenantConnections, adminSequelize } = require('./config/database');

  try {
    await closeAllTenantConnections();
    console.log('✅ All tenant database connections closed');

    await adminSequelize.close();
    console.log('✅ Admin database connection closed');

    console.log('✅ Graceful shutdown completed');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error during graceful shutdown:', error);
    process.exit(1);
  }
};

// Handle shutdown signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  console.error('❌ Uncaught Exception:', error);
  gracefulShutdown('uncaughtException');
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
  gracefulShutdown('unhandledRejection');
});

// Database connection and server startup
const startServer = async () => {
  try {
    // Initialize database models
    await syncModels();
    
    // Start server
    const server = app.listen(PORT, () => {
      console.log(`🚀 Sports2 Admin Dashboard API running on port ${PORT}`);
      console.log(`📊 Environment: ${process.env.NODE_ENV}`);
      console.log(`🔗 Health check: http://localhost:${PORT}/health`);
      console.log(`📚 API Base URL: http://localhost:${PORT}/api/admin`);
      
      if (process.env.NODE_ENV === 'development') {
        console.log('\n📋 Available Endpoints:');
        console.log('  Authentication:');
        console.log('    POST /api/admin/auth/login');
        console.log('    POST /api/admin/auth/register');
        console.log('    GET  /api/admin/auth/me');
        console.log('  Deployments:');
        console.log('    GET  /api/admin/deployments');
        console.log('    POST /api/admin/deployments');
        console.log('    GET  /api/admin/deployments/:id');
        console.log('    PUT  /api/admin/deployments/:id');
        console.log('  Service Requests:');
        console.log('    GET  /api/admin/service-requests');
        console.log('    POST /api/admin/service-requests');
        console.log('    GET  /api/admin/service-requests/:id');
        console.log('    PUT  /api/admin/service-requests/:id');
        console.log('  Users:');
        console.log('    GET  /api/admin/users');
        console.log('    GET  /api/admin/users/:deploymentId');
        console.log('    POST /api/admin/users/sync/:deploymentId');
        console.log('  Public:');
        console.log('    POST /api/service-requests (for receiving requests)');
      }

      // Start automated health checks
      if (process.env.ENABLE_HEALTH_CHECKS !== 'false') {
        try {
          const healthCheckResult = healthCheckJob.scheduleHealthChecks({
            runImmediately: false
          });
          console.log(`\n${healthCheckResult.message}`);
        } catch (healthCheckError) {
          console.error('Failed to start health check job:', healthCheckError.message);
        }
      }
    });

    // Handle server errors
    server.on('error', (error) => {
      if (error.code === 'EADDRINUSE') {
        console.error(`❌ Port ${PORT} is already in use`);
        process.exit(1);
      } else {
        console.error('❌ Server error:', error);
        process.exit(1);
      }
    });

  } catch (error) {
    console.error('❌ Unable to start server:', error);
    process.exit(1);
  }
};

// Start the server
startServer();
