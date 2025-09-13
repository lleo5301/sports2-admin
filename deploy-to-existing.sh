#!/bin/bash

# Deploy Sports2 Admin Dashboard to existing server
echo "🚀 Sports2 Admin Dashboard - Deployment to Existing Server"
echo "=========================================================="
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

print_error() {
    echo -e "${RED}❌ $1${NC}"
}

print_info() {
    echo -e "${BLUE}ℹ️  $1${NC}"
}

# Configuration
DOMAIN="admin.theprogram1814.com"
SERVER_IP="147.182.135.128"
DOCKER_IMAGE="sports2-admin-dashboard:latest"
DO_API_TOKEN="${DO_API_TOKEN:-dop_v1_9795063bee4c2697ace1c9685e50e14a7caf1aa22c046d2f23a90a30a8ef1a7f}"

echo "Target Server: $SERVER_IP"
echo "Domain: $DOMAIN"
echo ""

# Step 1: Update DNS
print_info "Updating DNS for $DOMAIN to point to $SERVER_IP..."

DOMAIN_BASE="theprogram1814.com"
RECORD_NAME="admin"

# Get existing A record
RECORDS=$(curl -s -X GET \
    -H "Authorization: Bearer $DO_API_TOKEN" \
    "https://api.digitalocean.com/v2/domains/$DOMAIN_BASE/records?type=A&name=$RECORD_NAME")

RECORD_ID=$(echo "$RECORDS" | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2)

if [ -n "$RECORD_ID" ]; then
    # Update existing record
    UPDATE_RESPONSE=$(curl -s -X PUT \
        -H "Authorization: Bearer $DO_API_TOKEN" \
        -H "Content-Type: application/json" \
        -d '{"data": "'$SERVER_IP'"}' \
        "https://api.digitalocean.com/v2/domains/$DOMAIN_BASE/records/$RECORD_ID")
    
    if echo "$UPDATE_RESPONSE" | grep -q '"id"'; then
        print_status "DNS A record updated successfully"
    else
        print_error "Failed to update DNS record"
        echo "$UPDATE_RESPONSE"
    fi
else
    # Create new record
    CREATE_RESPONSE=$(curl -s -X POST \
        -H "Authorization: Bearer $DO_API_TOKEN" \
        -H "Content-Type: application/json" \
        -d '{
            "type": "A",
            "name": "'$RECORD_NAME'",
            "data": "'$SERVER_IP'",
            "ttl": 300
        }' \
        "https://api.digitalocean.com/v2/domains/$DOMAIN_BASE/records")
    
    if echo "$CREATE_RESPONSE" | grep -q '"id"'; then
        print_status "DNS A record created successfully"
    else
        print_error "Failed to create DNS record"
        echo "$CREATE_RESPONSE"
    fi
fi

# Step 2: Save Docker image
print_info "Saving Docker image..."
docker save $DOCKER_IMAGE | gzip > admin-dashboard.tar.gz
print_status "Docker image saved ($(du -h admin-dashboard.tar.gz | cut -f1))"

# Step 3: Create deployment package
print_info "Creating deployment package..."

rm -rf deploy-package
mkdir -p deploy-package

# Copy necessary files
cp admin-dashboard.tar.gz deploy-package/
cp .env deploy-package/
cp nginx.conf deploy-package/ 2>/dev/null || true

# Create deployment script for the server
cat > deploy-package/setup.sh << 'SETUP_SCRIPT'
#!/bin/bash

echo "🚀 Setting up Sports2 Admin Dashboard..."
echo ""

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

# Check if Docker is installed
if ! command -v docker &> /dev/null; then
    echo "Installing Docker..."
    apt-get update
    apt-get install -y docker.io docker-compose
    systemctl start docker
    systemctl enable docker
fi

# Load the Docker image
echo "Loading Docker image..."
gunzip -c admin-dashboard.tar.gz | docker load

# Stop and remove existing container
docker stop sports2-admin 2>/dev/null
docker rm sports2-admin 2>/dev/null

# Create directories
mkdir -p /var/log/sports2-admin
mkdir -p /var/lib/sports2-admin/uploads

# Run the container
echo "Starting Sports2 Admin Dashboard..."
docker run -d \
    --name sports2-admin \
    --restart unless-stopped \
    -p 3001:3001 \
    -p 8080:3001 \
    --env-file .env \
    -v /var/log/sports2-admin:/app/logs \
    -v /var/lib/sports2-admin/uploads:/app/uploads \
    sports2-admin-dashboard:latest

# Wait for container to start
sleep 5

# Check if running
if docker ps | grep sports2-admin > /dev/null; then
    echo -e "${GREEN}✅ Container is running${NC}"
    echo ""
    echo "Container logs:"
    docker logs sports2-admin --tail 20
    echo ""
    
    # Test health endpoint
    if curl -f http://localhost:3001/health > /dev/null 2>&1; then
        echo -e "${GREEN}✅ Health check passed${NC}"
    else
        echo -e "${RED}⚠️  Health check failed${NC}"
    fi
else
    echo -e "${RED}❌ Container failed to start${NC}"
    docker logs sports2-admin
    exit 1
fi

# Setup Nginx if needed
if command -v nginx &> /dev/null; then
    echo ""
    echo "Configuring Nginx..."
    
    # Create Nginx configuration
    cat > /etc/nginx/sites-available/admin-dashboard << 'NGINX_CONFIG'
server {
    listen 80;
    server_name admin.theprogram1814.com;

    location / {
        proxy_pass http://localhost:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
NGINX_CONFIG

    # Enable the site
    ln -sf /etc/nginx/sites-available/admin-dashboard /etc/nginx/sites-enabled/
    
    # Test and reload Nginx
    nginx -t && systemctl reload nginx
    echo -e "${GREEN}✅ Nginx configured${NC}"
fi

echo ""
echo "=========================================="
echo -e "${GREEN}✅ Deployment Complete!${NC}"
echo "=========================================="
echo ""
echo "Access the dashboard at:"
echo "  • http://$(hostname -I | awk '{print $1}'):3001"
echo "  • http://admin.theprogram1814.com (once DNS propagates)"
echo ""
echo "Default credentials:"
echo "  • Email: admin@sports2.com"
echo "  • Password: Sports2Admin2024!kL9mP2xQ"
echo ""
echo "Useful commands:"
echo "  • View logs: docker logs sports2-admin"
echo "  • Restart: docker restart sports2-admin"
echo "  • Stop: docker stop sports2-admin"
echo ""
SETUP_SCRIPT

chmod +x deploy-package/setup.sh

# Create tarball
tar czf deploy-package.tar.gz deploy-package/
print_status "Deployment package created ($(du -h deploy-package.tar.gz | cut -f1))"

# Step 4: Display deployment instructions
echo ""
echo "=========================================="
echo "📋 DEPLOYMENT INSTRUCTIONS"
echo "=========================================="
echo ""
echo "The deployment package is ready: ${GREEN}deploy-package.tar.gz${NC}"
echo ""
echo "To deploy to your server ($SERVER_IP), run these commands:"
echo ""
echo "1. Copy the package to the server:"
echo "   ${BLUE}scp deploy-package.tar.gz root@$SERVER_IP:/root/${NC}"
echo ""
echo "2. SSH into the server:"
echo "   ${BLUE}ssh root@$SERVER_IP${NC}"
echo ""
echo "3. Extract and run the setup:"
echo "   ${BLUE}cd /root${NC}"
echo "   ${BLUE}tar xzf deploy-package.tar.gz${NC}"
echo "   ${BLUE}cd deploy-package${NC}"
echo "   ${BLUE}./setup.sh${NC}"
echo ""
echo "=========================================="
echo "🌐 ACCESS INFORMATION"
echo "=========================================="
echo ""
echo "Once deployed, the dashboard will be available at:"
echo "  • Domain: ${GREEN}http://$DOMAIN${NC} (DNS may take 5-10 minutes)"
echo "  • Direct: ${GREEN}http://$SERVER_IP:3001${NC}"
echo "  • Port 8080: ${GREEN}http://$SERVER_IP:8080${NC}"
echo ""
echo "Default admin credentials:"
echo "  • Email: ${YELLOW}admin@sports2.com${NC}"
echo "  • Password: ${YELLOW}Sports2Admin2024!kL9mP2xQ${NC}"
echo ""

# Save deployment info
cat > deployment-info.txt << EOF
Sports2 Admin Dashboard Deployment
===================================
Date: $(date)
Domain: $DOMAIN
Server IP: $SERVER_IP
DNS Status: Updated

Access URLs:
- http://$DOMAIN (after DNS propagation)
- http://$SERVER_IP:3001
- http://$SERVER_IP:8080

Default Credentials:
- Email: admin@sports2.com
- Password: Sports2Admin2024!kL9mP2xQ

Docker Commands:
- View logs: docker logs sports2-admin
- Restart: docker restart sports2-admin
- Stop: docker stop sports2-admin
- Status: docker ps | grep sports2-admin

Files on Server:
- Logs: /var/log/sports2-admin/
- Uploads: /var/lib/sports2-admin/uploads/
EOF

print_status "Deployment info saved to deployment-info.txt"

# Cleanup temporary files
rm -f admin-dashboard.tar.gz

echo ""
print_info "DNS propagation typically takes 5-10 minutes"
print_info "You can check DNS status with: nslookup $DOMAIN"
