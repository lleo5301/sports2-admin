# Sports2 Admin Dashboard

A comprehensive admin dashboard for managing Sports2 deployments (tenants), users, and service requests.

## 🚀 Quick Production Deployment

### Prerequisites
- Docker and Docker Compose
- Digital Ocean API token
- Server with public IP
- Domain: `admin.theprogram1814.com`

### One-Command Deployment
```bash
# Set your credentials
export DO_API_TOKEN='your-digital-ocean-api-token'
export SERVER_IP='your-server-ip-address'

# Deploy everything
./deploy-production.sh
```

This script will:
- ✅ Update DNS A record for `admin.theprogram1814.com`
- ✅ Set up encrypted secrets vault
- ✅ Generate SSL certificates (Let's Encrypt or self-signed)
- ✅ Build and deploy Docker containers
- ✅ Run database migrations
- ✅ Create initial admin user

## 🔐 Secrets Management

### Encrypted Vault
The deployment automatically sets up an encrypted secrets vault:

```bash
# Setup vault (done automatically during deployment)
./scripts/vault-setup.sh

# View secrets
vault-view

# Edit secrets
vault-edit

# Generate .env from vault
vault-env

# Create backup
vault-backup
```

### Manual Secrets
If you prefer manual configuration, secrets are stored in `SECRETS.txt`:
- JWT Secret: `bd8115388b142e37f12e11d17c70b4f36ac7e15408e28da18ce397191eaedcce`
- Default Admin: `admin@sports2.com` / `Sports2Admin2024!kL9mP2xQ`

## 🌐 Access

After deployment:
- **Frontend:** https://admin.theprogram1814.com
- **API:** https://admin.theprogram1814.com/api
- **Health:** https://admin.theprogram1814.com/health

## 🔧 Features

### Multi-Tenant Management
- Create and manage Sports2 deployments
- Monitor deployment health
- Configure resource limits
- Handle billing and subscriptions

### Service Request System
- Receive support tickets from deployments
- Priority-based SLA management
- Assignment and resolution tracking
- Public API endpoint for ticket submission

### User Analytics
- Cross-deployment user insights
- Activity tracking and engagement
- User synchronization from deployment databases
- Role-based analytics

### Security Features
- JWT authentication with 2FA support
- Role-based access control (super_admin, admin, support)
- Rate limiting and account lockout
- Encrypted secrets management
- SSL/TLS encryption

## 🛠️ Development

### Local Development
```bash
# Install dependencies
npm install
cd frontend && npm install && cd ..

# Start development servers
npm run dev:full
```

### Manual Setup
```bash
# Setup (installs dependencies, creates templates)
npm run setup

# Configure environment
cp env.production .env
# Edit .env with your database credentials

# Create database and run migrations
npm run db:create
npm run db:migrate
npm run db:seed

# Start backend only
npm run dev

# Start frontend only (in frontend/)
cd frontend && npm run dev
```

## 📊 API Endpoints

### Authentication
- `POST /api/admin/auth/login` - Admin login
- `POST /api/admin/auth/register` - Create admin users
- `GET /api/admin/auth/me` - Get profile
- `POST /api/admin/auth/setup-2fa` - Setup 2FA
- `POST /api/admin/auth/verify-2fa` - Verify 2FA

### Deployments
- `GET /api/admin/deployments` - List deployments
- `POST /api/admin/deployments` - Create deployment
- `GET /api/admin/deployments/:id` - Get deployment details
- `PUT /api/admin/deployments/:id` - Update deployment
- `GET /api/admin/deployments/:id/health` - Health check

### Service Requests
- `GET /api/admin/service-requests` - List requests
- `POST /api/admin/service-requests` - Create request
- `PUT /api/admin/service-requests/:id` - Update request
- `POST /api/admin/service-requests/:id/assign` - Assign request
- `POST /api/admin/service-requests/:id/resolve` - Resolve request

### Users (Cross-deployment)
- `GET /api/admin/users` - List all users
- `GET /api/admin/users/:deploymentId` - List deployment users
- `POST /api/admin/users/sync/:deploymentId` - Sync users
- `POST /api/admin/users/sync-all` - Sync all deployments

### Public Endpoints
- `POST /api/service-requests` - Submit service request (public)

## 🗄️ Database Architecture

### Admin Database (Separate)
- `admin_users` - Admin accounts with roles
- `deployments` - Tenant configurations
- `service_requests` - Support tickets
- `deployment_users` - Cached user data

### Tenant Databases
Each Sports2 deployment has its own database with the standard schema.

## 📈 Management Commands

### Docker Operations
```bash
# View logs
docker-compose logs -f admin-dashboard

# Restart services
docker-compose restart

# Stop everything
docker-compose down

# Shell access
docker-compose exec admin-dashboard sh
```

### Database Operations
```bash
# Run migrations
docker-compose exec admin-dashboard npm run db:migrate

# Seed data
docker-compose exec admin-dashboard npm run db:seed

# Database shell
docker-compose exec admin-dashboard npm run db:shell
```

### DNS Management
```bash
# Update DNS record
export DO_API_TOKEN='your-token' SERVER_IP='your-ip'
./scripts/update-dns.sh
```

## 🔒 Security

### Production Security Checklist
- ✅ Change default admin password
- ✅ Enable 2FA for all admin accounts
- ✅ Use valid SSL certificates (Let's Encrypt)
- ✅ Configure proper CORS origins
- ✅ Set up rate limiting
- ✅ Use encrypted secrets vault
- ✅ Regular security updates
- ✅ Monitor access logs

### Environment Variables
Key security settings in `.env`:
```bash
NODE_ENV=production
ADMIN_JWT_SECRET=your-jwt-secret
BCRYPT_ROUNDS=12
RATE_LIMIT_MAX_REQUESTS=50
CORS_ORIGINS=https://admin.theprogram1814.com
```

## 📦 Deployment Architecture

```
┌─────────────────┐    ┌──────────────────┐
│   Nginx Proxy   │────│  Admin Dashboard │
│   (SSL/HTTPS)   │    │   (Node.js API)  │
└─────────────────┘    └──────────────────┘
         │                       │
         │              ┌──────────────────┐
         └──────────────│  React Frontend  │
                        │   (Built Assets) │
                        └──────────────────┘
                                 │
                    ┌─────────────────────────┐
                    │   Admin Database        │
                    │   (PostgreSQL)          │
                    └─────────────────────────┘
                                 │
                    ┌─────────────────────────┐
                    │   Tenant Databases      │
                    │   (Multiple PostgreSQL) │
                    └─────────────────────────┘
```

## 🆘 Troubleshooting

### Common Issues

**DNS Not Resolving**
```bash
# Check DNS propagation
dig admin.theprogram1814.com
nslookup admin.theprogram1814.com

# Update DNS manually
./scripts/update-dns.sh
```

**SSL Certificate Issues**
```bash
# Regenerate self-signed certificates
rm ssl/admin.theprogram1814.com.*
./deploy-production.sh

# Use Let's Encrypt
sudo certbot certonly --standalone -d admin.theprogram1814.com
```

**Database Connection Failed**
```bash
# Check database credentials in .env
# Verify database exists and is accessible
# Check firewall and security groups
```

**Application Not Starting**
```bash
# Check logs
docker-compose logs admin-dashboard

# Verify environment
docker-compose exec admin-dashboard env

# Check health
curl -k https://admin.theprogram1814.com/health
```

## 📞 Support

For deployment issues:
1. Check the deployment logs
2. Verify environment configuration
3. Test database connectivity
4. Review DNS and SSL setup

**🎉 Your Sports2 Admin Dashboard is ready to manage all your deployments!**