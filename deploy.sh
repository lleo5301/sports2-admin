#!/bin/bash

# Sports2 Admin Dashboard Deployment Script
echo "🚀 Deploying Sports2 Admin Dashboard..."

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

print_status() {
    echo -e "${GREEN}✅ $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠️  $1${NC}"
}

print_error() {
    echo -e "${RED}❌ $1${NC}"
}

print_info() {
    echo -e "${BLUE}ℹ️  $1${NC}"
}

# Check if running as root
if [ "$EUID" -eq 0 ]; then
    print_error "Please do not run this script as root"
    exit 1
fi

# Check if Docker is installed
if ! command -v docker &> /dev/null; then
    print_error "Docker is not installed. Please install Docker first."
    exit 1
fi

# Check if Docker Compose is installed
if ! command -v docker-compose &> /dev/null && ! docker compose version &> /dev/null; then
    print_error "Docker Compose is not installed. Please install Docker Compose first."
    exit 1
fi

# Set Docker Compose command
if docker compose version &> /dev/null; then
    DOCKER_COMPOSE="docker compose"
else
    DOCKER_COMPOSE="docker-compose"
fi

print_status "Docker and Docker Compose are available"

# Check if .env file exists
if [ ! -f .env ]; then
    print_warning ".env file not found. Creating from template..."
    if [ -f env.example ]; then
        cp env.example .env
        print_status "Created .env file from template"
        print_warning "Please edit .env file with your configuration before continuing"
        print_info "Required variables to update:"
        echo "  - ADMIN_DB_HOST, ADMIN_DB_PORT, ADMIN_DB_USER, ADMIN_DB_PASSWORD"
        echo "  - TENANT_DB_HOST, TENANT_DB_PORT, TENANT_DB_USER, TENANT_DB_PASSWORD"
        echo "  - SMTP_USER, SMTP_PASS"
        echo "  - FRONTEND_URL, CORS_ORIGINS"
        echo ""
        read -p "Press Enter after updating .env file..."
    else
        print_error "env.example not found. Cannot create .env file."
        exit 1
    fi
fi

# Load secrets if available
if [ -f .secrets-generated ]; then
    print_status "Loading generated secrets..."
    source .secrets-generated
    
    # Update .env with secrets
    if [ -n "$ADMIN_JWT_SECRET" ]; then
        if grep -q "ADMIN_JWT_SECRET=" .env; then
            sed -i.bak "s/ADMIN_JWT_SECRET=.*/ADMIN_JWT_SECRET=$ADMIN_JWT_SECRET/" .env
        else
            echo "ADMIN_JWT_SECRET=$ADMIN_JWT_SECRET" >> .env
        fi
    fi
    
    print_status "Secrets applied to .env file"
else
    print_warning "No secrets file found. Make sure to set ADMIN_JWT_SECRET in .env"
fi

# Create necessary directories
mkdir -p logs uploads ssl

# Check if SSL certificates exist
if [ ! -f ssl/admin.theprogram1814.com.crt ] || [ ! -f ssl/admin.theprogram1814.com.key ]; then
    print_warning "SSL certificates not found. Creating self-signed certificates for development..."
    openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
        -keyout ssl/admin.theprogram1814.com.key \
        -out ssl/admin.theprogram1814.com.crt \
        -subj "/C=US/ST=State/L=City/O=TheProgram1814/CN=admin.theprogram1814.com"
    print_status "Self-signed SSL certificates created"
    print_warning "For production, replace with valid SSL certificates"
fi

# Build and start the application
print_info "Building and starting the admin dashboard..."

# Stop existing containers
$DOCKER_COMPOSE down

# Build the application
print_info "Building Docker image..."
$DOCKER_COMPOSE build --no-cache

if [ $? -ne 0 ]; then
    print_error "Docker build failed"
    exit 1
fi

print_status "Docker image built successfully"

# Start the application
print_info "Starting admin dashboard..."
$DOCKER_COMPOSE up -d

if [ $? -ne 0 ]; then
    print_error "Failed to start admin dashboard"
    exit 1
fi

print_status "Admin dashboard started successfully"

# Wait for the application to be ready
print_info "Waiting for application to be ready..."
sleep 10

# Check if the application is responding
for i in {1..30}; do
    if curl -f http://localhost:3001/health &> /dev/null; then
        print_status "Application is responding"
        break
    fi
    if [ $i -eq 30 ]; then
        print_error "Application failed to start properly"
        print_info "Checking logs..."
        $DOCKER_COMPOSE logs admin-dashboard
        exit 1
    fi
    sleep 2
done

# Run database migrations
print_info "Running database migrations..."
$DOCKER_COMPOSE exec admin-dashboard npm run db:migrate

if [ $? -eq 0 ]; then
    print_status "Database migrations completed"
else
    print_warning "Database migrations failed. You may need to run them manually."
fi

# Seed initial admin user
print_info "Seeding initial admin user..."
$DOCKER_COMPOSE exec admin-dashboard npm run db:seed

if [ $? -eq 0 ]; then
    print_status "Initial admin user created"
else
    print_warning "Failed to seed initial admin user. You may need to create manually."
fi

# Display deployment information
echo ""
echo "🎉 Deployment completed successfully!"
echo ""
print_info "Admin Dashboard URLs:"
echo "  🌐 Frontend: https://localhost (or your domain)"
echo "  🔗 API: https://localhost/api"
echo "  ❤️  Health Check: https://localhost/health"
echo ""
print_info "Default Admin Credentials:"
echo "  📧 Email: admin@sports2.com"
if [ -f .secrets-generated ] && grep -q "DEFAULT_ADMIN_PASSWORD=" .secrets-generated; then
    ADMIN_PASS=$(grep "DEFAULT_ADMIN_PASSWORD=" .secrets-generated | cut -d'=' -f2)
    echo "  🔑 Password: $ADMIN_PASS"
else
    echo "  🔑 Password: admin123!"
fi
echo ""
print_warning "Security Reminders:"
echo "  1. Change the default admin password immediately"
echo "  2. Enable 2FA for all admin accounts"
echo "  3. Replace self-signed SSL certificates with valid ones"
echo "  4. Review and update CORS origins in production"
echo "  5. Set up proper backup procedures"
echo ""
print_info "Useful Commands:"
echo "  📊 View logs: $DOCKER_COMPOSE logs -f admin-dashboard"
echo "  🔄 Restart: $DOCKER_COMPOSE restart admin-dashboard"
echo "  🛑 Stop: $DOCKER_COMPOSE down"
echo "  🔧 Shell access: $DOCKER_COMPOSE exec admin-dashboard sh"
echo ""
print_status "Deployment complete! 🚀"
