#!/bin/bash

# Simple deployment script for Sports2 Admin Dashboard
# This will deploy to a new Digital Ocean droplet

echo "🚀 Sports2 Admin Dashboard - Simple Production Deployment"
echo "=================================================="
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
DOCKER_IMAGE="sports2-admin-dashboard:latest"

# Check if we have the DO API token
if [ -z "$DO_API_TOKEN" ]; then
    # Try to load from .env file
    if [ -f .env ]; then
        export $(grep DO_API_TOKEN .env | xargs)
    fi
fi

if [ -z "$DO_API_TOKEN" ]; then
    print_error "DO_API_TOKEN not found. Please set it:"
    echo "export DO_API_TOKEN='your-digital-ocean-api-token'"
    exit 1
fi

# Step 1: Create a new droplet if needed
print_info "Checking for existing droplet..."
DROPLET_NAME="sports2-admin-dashboard"

# Check if droplet exists
DROPLET_INFO=$(curl -s -X GET \
    -H "Authorization: Bearer $DO_API_TOKEN" \
    "https://api.digitalocean.com/v2/droplets?name=$DROPLET_NAME")

DROPLET_ID=$(echo "$DROPLET_INFO" | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2)

if [ -z "$DROPLET_ID" ]; then
    print_info "Creating new droplet..."
    
    # Create droplet
    CREATE_RESPONSE=$(curl -s -X POST \
        -H "Authorization: Bearer $DO_API_TOKEN" \
        -H "Content-Type: application/json" \
        -d '{
            "name": "'$DROPLET_NAME'",
            "region": "nyc3",
            "size": "s-1vcpu-1gb",
            "image": "docker-20-04",
            "ssh_keys": [],
            "backups": false,
            "ipv6": false,
            "monitoring": true,
            "tags": ["sports2", "admin"]
        }' \
        "https://api.digitalocean.com/v2/droplets")
    
    DROPLET_ID=$(echo "$CREATE_RESPONSE" | grep -o '"id":[0-9]*' | cut -d: -f2)
    
    if [ -z "$DROPLET_ID" ]; then
        print_error "Failed to create droplet"
        echo "$CREATE_RESPONSE"
        exit 1
    fi
    
    print_status "Droplet created with ID: $DROPLET_ID"
    print_info "Waiting for droplet to be ready (this may take 2-3 minutes)..."
    sleep 60
fi

# Get droplet IP
print_info "Getting droplet IP address..."
DROPLET_DETAILS=$(curl -s -X GET \
    -H "Authorization: Bearer $DO_API_TOKEN" \
    "https://api.digitalocean.com/v2/droplets/$DROPLET_ID")

SERVER_IP=$(echo "$DROPLET_DETAILS" | grep -o '"ip_address":"[^"]*"' | head -1 | cut -d'"' -f4)

if [ -z "$SERVER_IP" ]; then
    print_error "Could not get droplet IP address"
    exit 1
fi

print_status "Server IP: $SERVER_IP"

# Step 2: Update DNS
print_info "Updating DNS for $DOMAIN..."

# Get existing A record ID
DOMAIN_BASE="theprogram1814.com"
RECORD_NAME="admin"

RECORDS=$(curl -s -X GET \
    -H "Authorization: Bearer $DO_API_TOKEN" \
    "https://api.digitalocean.com/v2/domains/$DOMAIN_BASE/records?type=A&name=$RECORD_NAME")

RECORD_ID=$(echo "$RECORDS" | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2)

if [ -n "$RECORD_ID" ]; then
    # Update existing record
    curl -s -X PUT \
        -H "Authorization: Bearer $DO_API_TOKEN" \
        -H "Content-Type: application/json" \
        -d '{"data": "'$SERVER_IP'"}' \
        "https://api.digitalocean.com/v2/domains/$DOMAIN_BASE/records/$RECORD_ID" > /dev/null
    
    print_status "DNS A record updated"
else
    # Create new record
    curl -s -X POST \
        -H "Authorization: Bearer $DO_API_TOKEN" \
        -H "Content-Type: application/json" \
        -d '{
            "type": "A",
            "name": "'$RECORD_NAME'",
            "data": "'$SERVER_IP'",
            "ttl": 300
        }' \
        "https://api.digitalocean.com/v2/domains/$DOMAIN_BASE/records" > /dev/null
    
    print_status "DNS A record created"
fi

# Step 3: Save the Docker image
print_info "Saving Docker image..."
docker save $DOCKER_IMAGE | gzip > admin-dashboard.tar.gz
print_status "Docker image saved to admin-dashboard.tar.gz"

# Step 4: Create deployment package
print_info "Creating deployment package..."

# Create a deployment directory
rm -rf deploy-package
mkdir -p deploy-package

# Copy necessary files
cp admin-dashboard.tar.gz deploy-package/
cp .env deploy-package/
cp docker-compose.yml deploy-package/ 2>/dev/null || true
cp nginx.conf deploy-package/ 2>/dev/null || true

# Create a simple deployment script for the server
cat > deploy-package/run-on-server.sh << 'EOF'
#!/bin/bash

echo "Setting up Sports2 Admin Dashboard on server..."

# Load Docker image
echo "Loading Docker image..."
gunzip -c admin-dashboard.tar.gz | docker load

# Stop existing container if running
docker stop sports2-admin 2>/dev/null
docker rm sports2-admin 2>/dev/null

# Run the container
echo "Starting container..."
docker run -d \
    --name sports2-admin \
    --restart unless-stopped \
    -p 80:3001 \
    -p 443:3001 \
    --env-file .env \
    sports2-admin-dashboard:latest

# Check if running
sleep 5
if docker ps | grep sports2-admin > /dev/null; then
    echo "✅ Container is running"
    docker logs sports2-admin --tail 20
else
    echo "❌ Container failed to start"
    docker logs sports2-admin
    exit 1
fi

echo ""
echo "Deployment complete!"
echo "Access the dashboard at: http://$1"
EOF

chmod +x deploy-package/run-on-server.sh

# Create tarball
tar czf deploy-package.tar.gz deploy-package/
print_status "Deployment package created"

# Step 5: Provide manual deployment instructions
echo ""
echo "=========================================="
echo "📋 DEPLOYMENT PACKAGE READY"
echo "=========================================="
echo ""
echo "The deployment package has been created: deploy-package.tar.gz"
echo ""
echo "To complete deployment, you need to:"
echo ""
echo "1. Copy the package to your server:"
echo "   ${BLUE}scp deploy-package.tar.gz root@$SERVER_IP:/root/${NC}"
echo ""
echo "2. SSH into the server:"
echo "   ${BLUE}ssh root@$SERVER_IP${NC}"
echo ""
echo "3. Extract and run the deployment:"
echo "   ${BLUE}tar xzf deploy-package.tar.gz${NC}"
echo "   ${BLUE}cd deploy-package${NC}"
echo "   ${BLUE}./run-on-server.sh $SERVER_IP${NC}"
echo ""
echo "=========================================="
echo "🌐 ACCESS URLS"
echo "=========================================="
echo ""
echo "Once deployed, access your dashboard at:"
echo "  • Domain: ${GREEN}https://$DOMAIN${NC}"
echo "  • Direct IP: ${GREEN}http://$SERVER_IP${NC}"
echo ""
echo "Default admin credentials:"
echo "  • Email: admin@sports2.com"
echo "  • Password: Sports2Admin2024!kL9mP2xQ"
echo ""
echo "=========================================="
echo ""

# Save deployment info
cat > deployment-info.txt << EOF
Sports2 Admin Dashboard Deployment
===================================
Date: $(date)
Domain: $DOMAIN
Server IP: $SERVER_IP
Droplet ID: $DROPLET_ID
Droplet Name: $DROPLET_NAME

Default Credentials:
- Email: admin@sports2.com
- Password: Sports2Admin2024!kL9mP2xQ

Access URLs:
- https://$DOMAIN
- http://$SERVER_IP

Docker Container: sports2-admin
Docker Image: $DOCKER_IMAGE
EOF

print_status "Deployment info saved to deployment-info.txt"

# Cleanup
rm -f admin-dashboard.tar.gz
