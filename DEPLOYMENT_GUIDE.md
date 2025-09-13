# Sports2 Admin Dashboard - Deployment Guide

## 🚀 Quick Deployment

### Prerequisites
- Docker and Docker Compose installed
- Digital Ocean PostgreSQL database access
- Domain name (optional, can use IP)

### 1. Setup Secrets
```bash
# View generated secrets
cat .secrets-generated

# Copy secrets to a secure location (password manager, etc.)
cp .secrets-generated ~/secure-backup/sports2-admin-secrets.txt
```

### 2. Configure Environment
```bash
# Copy production environment template
cp env.production .env

# Edit with your actual values
nano .env
```

**Required Updates in .env:**
- `ADMIN_DB_HOST` - Your Digital Ocean database host
- `ADMIN_DB_PORT` - Your Digital Ocean database port (usually 25061)
- `ADMIN_DB_USER` - Database username for admin database
- `ADMIN_DB_PASSWORD` - Use password from .secrets-generated
- `TENANT_DB_*` - Same as above but for accessing tenant databases
- `SMTP_USER` - Your Gmail address for sending emails
- `SMTP_PASS` - Gmail app password (not your regular password)
- `FRONTEND_URL` - Your domain (e.g., https://admin.sports2.com)
- `CORS_ORIGINS` - Allowed origins for CORS

### 3. Deploy
```bash
# Run the deployment script
./deploy.sh
```

The script will:
- ✅ Build Docker images
- ✅ Create SSL certificates (self-signed for development)
- ✅ Start all services
- ✅ Run database migrations
- ✅ Create initial admin user

## 🔐 Security Configuration

### Generated Secrets (Stored in .secrets-generated)
```
ADMIN_JWT_SECRET=bd8115388b142e37f12e11d17c70b4f36ac7e15408e28da18ce397191eaedcce
ADMIN_DB_PASSWORD=admin_secure_password_2024_+r0XiL4sGxo5050VqQFWVg==
TENANT_DB_PASSWORD=tenant_secure_password_2024_7yTQejVuX5Hd4k+qs402iw==
DEFAULT_ADMIN_PASSWORD=Sports2Admin2024![generated]
ENCRYPTION_KEY=5601b266f4901219f3d264d338eb45dc23c0b8b50ea3151562bd9b89c6b46a66
SESSION_SECRET=2142df351df86a5e8768b0bce125b61dd5d94cdddd55115da6b5cba342250e51
BACKUP_ENCRYPTION_KEY=[generated]
```

**⚠️ IMPORTANT: Store these secrets securely and never commit them to version control!**

### Default Admin Account
- **Email:** admin@sports2.com
- **Password:** Check `DEFAULT_ADMIN_PASSWORD` in `.secrets-generated`
- **Role:** super_admin

**🔒 Change this password immediately after first login!**

## 🌐 Access URLs

After deployment:
- **Frontend:** https://localhost or https://your-domain.com
- **API:** https://localhost/api or https://your-domain.com/api  
- **Health Check:** https://localhost/health

## 📊 Post-Deployment Steps

### 1. Initial Setup
1. Access the admin dashboard
2. Login with default credentials
3. **Change admin password immediately**
4. Enable 2FA for the admin account
5. Create additional admin users if needed

### 2. SSL Certificates (Production)
Replace self-signed certificates:
```bash
# Copy your SSL certificates to:
cp your-domain.crt ssl/admin.sports2.com.crt
cp your-domain.key ssl/admin.sports2.com.key

# Restart nginx
docker-compose restart nginx
```

### 3. Database Setup
The admin dashboard uses a **separate database** from your tenant databases:

```sql
-- Create admin database on your Digital Ocean PostgreSQL
CREATE DATABASE sports2_admin;
CREATE USER sports2_admin_user WITH PASSWORD 'your-secure-password';
GRANT ALL PRIVILEGES ON DATABASE sports2_admin TO sports2_admin_user;
```

### 4. Configure Tenant Access
Update `.env` with your existing Sports2 database credentials to allow the admin dashboard to:
- Monitor deployment health
- Sync user data for analytics
- Connect to multiple tenant databases

## 🔧 Management Commands

### Docker Management
```bash
# View logs
docker-compose logs -f admin-dashboard

# Restart services
docker-compose restart

# Stop everything
docker-compose down

# Shell access
docker-compose exec admin-dashboard sh

# Database migrations
docker-compose exec admin-dashboard npm run db:migrate

# Create new admin user
docker-compose exec admin-dashboard npm run db:seed
```

### Database Operations
```bash
# Run migrations
docker-compose exec admin-dashboard npm run db:migrate

# Seed data
docker-compose exec admin-dashboard npm run db:seed

# Reset database (careful!)
docker-compose exec admin-dashboard npm run db:reset
```

## 🔍 Monitoring & Troubleshooting

### Health Checks
```bash
# Check application health
curl https://your-domain.com/health

# Check all services
docker-compose ps

# View detailed logs
docker-compose logs admin-dashboard
```

### Common Issues

**1. Database Connection Failed**
- Check database credentials in `.env`
- Ensure database is accessible from your server
- Verify database exists and user has permissions

**2. SSL Certificate Issues**
- For development, self-signed certificates are created automatically
- For production, replace with valid certificates in `ssl/` directory

**3. CORS Errors**
- Update `CORS_ORIGINS` in `.env` with your actual domain
- Restart the application after changes

**4. Email Not Working**
- Use Gmail app password, not regular password
- Enable 2-factor authentication on Gmail account
- Generate app-specific password

## 📈 Scaling & Production

### Production Recommendations
1. **Use a reverse proxy** (included nginx configuration)
2. **Set up SSL certificates** from a trusted CA
3. **Configure monitoring** (logs, metrics, alerts)
4. **Set up automated backups** for the admin database
5. **Use environment-specific secrets** management
6. **Configure log rotation**
7. **Set up firewall rules** to restrict access

### Environment Variables for Production
```bash
# In your .env file:
NODE_ENV=production
LOG_LEVEL=warn
RATE_LIMIT_MAX_REQUESTS=50  # Lower for production
BCRYPT_ROUNDS=12           # Higher for production
```

## 🔄 Updates & Maintenance

### Updating the Admin Dashboard
```bash
# Pull latest changes
git pull origin main

# Rebuild and restart
docker-compose down
docker-compose build --no-cache
docker-compose up -d

# Run any new migrations
docker-compose exec admin-dashboard npm run db:migrate
```

### Backup Strategy
1. **Database backups:** Regular PostgreSQL dumps
2. **Configuration backups:** Store `.env` and secrets securely
3. **Volume backups:** Backup Docker volumes for logs/uploads

## 📞 Support

For issues or questions:
1. Check the logs: `docker-compose logs admin-dashboard`
2. Verify configuration in `.env`
3. Check database connectivity
4. Review this deployment guide

**🎉 Your Sports2 Admin Dashboard is now deployed and ready to manage your deployments!**
