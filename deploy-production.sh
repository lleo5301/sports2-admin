#!/bin/bash

# Sports2 Admin Dashboard - Production Deployment Script
# Handles DNS updates, SSL certificates, and vault integration

echo "🚀 Sports2 Admin Dashboard - Production Deployment"
echo "Domain: admin.theprogram1814.com"
echo ""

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

# Function to check required environment variables
check_env_vars() {
    local missing_vars=()
    
    if [ -z "$DO_API_TOKEN" ]; then
        missing_vars+=("DO_API_TOKEN")
    fi
    
    if [ -z "$SERVER_IP" ]; then
        missing_vars+=("SERVER_IP")
    fi
    
    if [ ${#missing_vars[@]} -ne 0 ]; then
        print_error "Missing required environment variables:"
        for var in "${missing_vars[@]}"; do
            echo "  - $var"
        done
        echo ""
        print_info "Please set the missing variables:"
        echo "  export DO_API_TOKEN='your-digital-ocean-api-token'"
        echo "  export SERVER_IP='your.server.ip.address'"
        echo ""
        print_info "Or create a .env.deploy file with these variables"
        return 1
    fi
    
    return 0
}

# Load deployment environment if exists
if [ -f ".env.deploy" ]; then
    print_info "Loading deployment environment..."
    source .env.deploy
    print_status "Deployment environment loaded"
fi

# Check required tools
print_info "Checking required tools..."
required_tools=("docker" "curl" "jq" "openssl")
missing_tools=()

for tool in "${required_tools[@]}"; do
    if ! command -v "$tool" &> /dev/null; then
        missing_tools+=("$tool")
    fi
done

if [ ${#missing_tools[@]} -ne 0 ]; then
    print_error "Missing required tools:"
    for tool in "${missing_tools[@]}"; do
        echo "  - $tool"
    done
    print_info "Please install the missing tools and try again"
    exit 1
fi

print_status "All required tools are available"

# Check environment variables
if ! check_env_vars; then
    exit 1
fi

print_status "Environment variables configured"

# Step 1: Update DNS record
print_info "Step 1: Updating DNS record for admin.theprogram1814.com..."
if [ -f "scripts/update-dns.sh" ]; then
    ./scripts/update-dns.sh
    if [ $? -eq 0 ]; then
        print_status "DNS record updated successfully"
    else
        print_error "DNS update failed"
        read -p "Continue with deployment anyway? (y/N): " -n 1 -r
        echo
        if [[ ! $REPLY =~ ^[Yy]$ ]]; then
            exit 1
        fi
    fi
else
    print_warning "DNS update script not found. Skipping DNS update."
fi

# Step 2: Setup or use vault for secrets
print_info "Step 2: Setting up secrets management..."
VAULT_DIR="$HOME/.sports2-vault"

if [ ! -d "$VAULT_DIR" ]; then
    print_info "Vault not found. Setting up secrets vault..."
    if [ -f "scripts/vault-setup.sh" ]; then
        ./scripts/vault-setup.sh
        print_status "Secrets vault created"
    else
        print_warning "Vault setup script not found. Using manual .env configuration."
    fi
else
    print_status "Using existing secrets vault"
fi

# Step 3: Generate environment configuration
print_info "Step 3: Configuring environment..."

if [ -d "$VAULT_DIR" ]; then
    print_info "Generating .env from vault..."
    "$VAULT_DIR/manage-vault.sh" env
    if [ $? -eq 0 ]; then
        print_status "Environment configuration generated from vault"
    else
        print_warning "Failed to generate from vault, using manual configuration"
    fi
fi

# Ensure .env exists
if [ ! -f ".env" ]; then
    if [ -f "env.production" ]; then
        print_info "Creating .env from production template..."
        cp env.production .env
        print_warning "Please edit .env with your actual configuration"
        read -p "Press Enter after updating .env file..."
    else
        print_error ".env file not found and no template available"
        exit 1
    fi
fi

# Update .env with deployment-specific values
print_info "Updating .env with deployment values..."

# Update domain in .env
sed -i.bak "s|FRONTEND_URL=.*|FRONTEND_URL=https://admin.theprogram1814.com|g" .env
sed -i.bak "s|CORS_ORIGINS=.*|CORS_ORIGINS=https://admin.theprogram1814.com,https://theprogram1814.com|g" .env

# Add DO API token if provided
if [ -n "$DO_API_TOKEN" ]; then
    if grep -q "DO_API_TOKEN=" .env; then
        sed -i.bak "s|DO_API_TOKEN=.*|DO_API_TOKEN=$DO_API_TOKEN|g" .env
    else
        echo "DO_API_TOKEN=$DO_API_TOKEN" >> .env
    fi
fi

print_status "Environment configuration updated"

# Step 4: SSL Certificate setup
print_info "Step 4: Setting up SSL certificates..."
mkdir -p ssl

SSL_CERT="ssl/admin.theprogram1814.com.crt"
SSL_KEY="ssl/admin.theprogram1814.com.key"

if [ ! -f "$SSL_CERT" ] || [ ! -f "$SSL_KEY" ]; then
    print_warning "SSL certificates not found."
    print_info "Options:"
    echo "  1. Use Let's Encrypt (recommended for production)"
    echo "  2. Use self-signed certificates (development/testing)"
    echo "  3. Provide your own certificates"
    echo ""
    
    read -p "Choose option (1-3): " -n 1 -r
    echo
    
    case $REPLY in
        1)
            print_info "Setting up Let's Encrypt certificates..."
            # Install certbot if not available
            if ! command -v certbot &> /dev/null; then
                print_warning "Certbot not found. Installing..."
                if command -v apt-get &> /dev/null; then
                    sudo apt-get update && sudo apt-get install -y certbot
                elif command -v yum &> /dev/null; then
                    sudo yum install -y certbot
                else
                    print_error "Cannot install certbot automatically. Please install it manually."
                    exit 1
                fi
            fi
            
            print_info "Obtaining SSL certificate from Let's Encrypt..."
            sudo certbot certonly --standalone -d admin.theprogram1814.com --non-interactive --agree-tos --email admin@theprogram1814.com
            
            if [ $? -eq 0 ]; then
                # Copy certificates to our ssl directory
                sudo cp "/etc/letsencrypt/live/admin.theprogram1814.com/fullchain.pem" "$SSL_CERT"
                sudo cp "/etc/letsencrypt/live/admin.theprogram1814.com/privkey.pem" "$SSL_KEY"
                sudo chown $(whoami):$(whoami) "$SSL_CERT" "$SSL_KEY"
                print_status "Let's Encrypt certificates installed"
            else
                print_error "Let's Encrypt certificate generation failed"
                print_info "Falling back to self-signed certificates"
                REPLY=2
            fi
            ;;
        2)
            print_info "Creating self-signed certificates..."
            ;;
        3)
            print_info "Please place your SSL certificates at:"
            echo "  Certificate: $SSL_CERT"
            echo "  Private Key: $SSL_KEY"
            read -p "Press Enter when certificates are in place..."
            ;;
    esac
    
    # Create self-signed certificates if needed
    if [ "$REPLY" = "2" ] || [ ! -f "$SSL_CERT" ]; then
        print_info "Creating self-signed certificates..."
        openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
            -keyout "$SSL_KEY" \
            -out "$SSL_CERT" \
            -subj "/C=US/ST=State/L=City/O=TheProgram1814/CN=admin.theprogram1814.com"
        print_status "Self-signed SSL certificates created"
        print_warning "For production, consider using Let's Encrypt or valid SSL certificates"
    fi
else
    print_status "SSL certificates found"
fi

# Step 5: Docker deployment
print_info "Step 5: Building and deploying application..."

# Set Docker Compose command
if docker compose version &> /dev/null; then
    DOCKER_COMPOSE="docker compose"
else
    DOCKER_COMPOSE="docker-compose"
fi

# Stop existing containers
print_info "Stopping existing containers..."
$DOCKER_COMPOSE down

# Build the application
print_info "Building Docker images..."
$DOCKER_COMPOSE build --no-cache

if [ $? -ne 0 ]; then
    print_error "Docker build failed"
    exit 1
fi

print_status "Docker images built successfully"

# Start the application
print_info "Starting admin dashboard..."
$DOCKER_COMPOSE up -d

if [ $? -ne 0 ]; then
    print_error "Failed to start admin dashboard"
    exit 1
fi

print_status "Admin dashboard started successfully"

# Step 6: Wait for application and run setup
print_info "Step 6: Waiting for application to be ready..."
sleep 15

# Check if the application is responding
for i in {1..30}; do
    if curl -f -k https://localhost/health &> /dev/null || curl -f http://localhost:3001/health &> /dev/null; then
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
$DOCKER_COMPOSE exec -T admin-dashboard npm run db:migrate

if [ $? -eq 0 ]; then
    print_status "Database migrations completed"
else
    print_warning "Database migrations failed. You may need to run them manually."
fi

# Seed initial admin user
print_info "Seeding initial admin user..."
$DOCKER_COMPOSE exec -T admin-dashboard npm run db:seed

if [ $? -eq 0 ]; then
    print_status "Initial admin user created"
else
    print_warning "Failed to seed initial admin user. You may need to create manually."
fi

# Step 7: Final verification and cleanup
print_info "Step 7: Final verification..."

# Test the application
if curl -f -k "https://admin.theprogram1814.com/health" &> /dev/null; then
    print_status "Application is accessible via domain"
elif curl -f -k "https://$SERVER_IP/health" &> /dev/null; then
    print_status "Application is accessible via IP"
    print_warning "DNS may still be propagating for domain access"
else
    print_warning "Application health check failed via HTTPS"
    if curl -f "http://$SERVER_IP:3001/health" &> /dev/null; then
        print_info "Application is running but may have SSL/proxy issues"
    fi
fi

# Security cleanup
print_info "Cleaning up sensitive files..."
rm -f .env.bak

# Secure the .env file
chmod 600 .env

# Display deployment summary
echo ""
echo "🎉 Deployment completed!"
echo ""
print_info "Admin Dashboard URLs:"
echo "  🌐 Primary: https://admin.theprogram1814.com"
echo "  🔗 Direct: https://$SERVER_IP"
echo "  ❤️  Health: https://admin.theprogram1814.com/health"
echo ""
print_info "Default Admin Credentials:"
echo "  📧 Email: admin@sports2.com"
if [ -d "$VAULT_DIR" ]; then
    echo "  🔑 Password: (stored in vault - use: vault-view)"
else
    echo "  🔑 Password: Sports2Admin2024!kL9mP2xQ"
fi
echo ""
print_warning "Security Checklist:"
echo "  ✓ Change default admin password immediately"
echo "  ✓ Enable 2FA for admin accounts"
echo "  ✓ Review SSL certificate setup"
echo "  ✓ Verify DNS propagation"
echo "  ✓ Test all functionality"
echo "  ✓ Set up monitoring and backups"
echo ""
print_info "Management Commands:"
echo "  📊 Logs: $DOCKER_COMPOSE logs -f"
echo "  🔄 Restart: $DOCKER_COMPOSE restart"
echo "  🛑 Stop: $DOCKER_COMPOSE down"
if [ -d "$VAULT_DIR" ]; then
    echo "  🔐 Vault: vault-view, vault-edit, vault-backup"
fi
echo ""
print_status "Production deployment complete! 🚀"
