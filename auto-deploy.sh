#!/bin/bash

# Automated deployment script for Sports2 Admin Dashboard
echo "🚀 Starting automated deployment to production server..."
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
SERVER_IP="147.182.135.128"
DEPLOY_PACKAGE="deploy-package.tar.gz"

# Check if deployment package exists
if [ ! -f "$DEPLOY_PACKAGE" ]; then
    print_error "Deployment package not found. Please run ./deploy-to-existing.sh first"
    exit 1
fi

print_info "Deployment package found: $DEPLOY_PACKAGE"

# Step 1: Copy the package to server
print_info "Copying deployment package to server..."
echo "Please enter the SSH password when prompted:"
scp "$DEPLOY_PACKAGE" root@$SERVER_IP:/root/

if [ $? -eq 0 ]; then
    print_status "Package copied successfully"
else
    print_error "Failed to copy package. Please check your SSH access"
    exit 1
fi

# Step 2: Execute deployment on server
print_info "Executing deployment on server..."
echo "Please enter the SSH password when prompted:"

ssh root@$SERVER_IP << 'REMOTE_SCRIPT'
#!/bin/bash

echo "🚀 Executing deployment on server..."
echo ""

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
BLUE='\033[0;34m'
NC='\033[0m'

cd /root

# Extract the package
echo "Extracting deployment package..."
tar xzf deploy-package.tar.gz

if [ $? -ne 0 ]; then
    echo -e "${RED}Failed to extract package${NC}"
    exit 1
fi

cd deploy-package

# Make setup script executable
chmod +x setup.sh

# Run the setup
echo "Running setup script..."
./setup.sh

# Check deployment status
echo ""
echo "Checking deployment status..."
if docker ps | grep sports2-admin > /dev/null; then
    echo -e "${GREEN}✅ Admin dashboard is running!${NC}"
    echo ""
    echo "Container status:"
    docker ps | grep sports2-admin
    echo ""
    echo "Recent logs:"
    docker logs sports2-admin --tail 10
else
    echo -e "${RED}❌ Container is not running${NC}"
    echo "Attempting to view logs:"
    docker logs sports2-admin --tail 20
fi

echo ""
echo "Testing health endpoint..."
if curl -f http://localhost:3001/health > /dev/null 2>&1; then
    echo -e "${GREEN}✅ Health check passed!${NC}"
    curl -s http://localhost:3001/health | python3 -m json.tool 2>/dev/null || curl -s http://localhost:3001/health
else
    echo -e "${RED}❌ Health check failed${NC}"
fi

echo ""
echo "==========================================
echo "Deployment completed on server!"
echo "=========================================="
REMOTE_SCRIPT

if [ $? -eq 0 ]; then
    print_status "Remote deployment completed"
else
    print_error "Remote deployment encountered issues"
fi

# Step 3: Test the deployment
echo ""
print_info "Testing deployment accessibility..."
echo ""

# Test direct IP access
print_info "Testing direct IP access (http://$SERVER_IP:3001)..."
if curl -f -s "http://$SERVER_IP:3001/health" > /dev/null 2>&1; then
    print_status "Direct IP access is working!"
    echo "Response from health endpoint:"
    curl -s "http://$SERVER_IP:3001/health" | python3 -m json.tool 2>/dev/null || curl -s "http://$SERVER_IP:3001/health"
else
    print_error "Direct IP access failed. The server might need a few moments to start."
fi

echo ""

# Test domain access
print_info "Testing domain access (http://admin.theprogram1814.com)..."
if curl -f -s "http://admin.theprogram1814.com/health" > /dev/null 2>&1; then
    print_status "Domain access is working!"
else
    print_info "Domain not accessible yet. DNS propagation may take 5-10 minutes."
fi

# Final summary
echo ""
echo "=========================================="
echo "🎉 DEPLOYMENT SUMMARY"
echo "=========================================="
echo ""
echo -e "${GREEN}Deployment package has been deployed to the server!${NC}"
echo ""
echo "Access URLs:"
echo "  • Direct IP: ${BLUE}http://$SERVER_IP:3001${NC}"
echo "  • Domain: ${BLUE}http://admin.theprogram1814.com${NC} (may take 5-10 minutes for DNS)"
echo ""
echo "Default Admin Credentials:"
echo "  • Email: ${YELLOW}admin@sports2.com${NC}"
echo "  • Password: ${YELLOW}Sports2Admin2024!kL9mP2xQ${NC}"
echo ""
echo "Useful Commands (run on server):"
echo "  • View logs: ${BLUE}docker logs sports2-admin${NC}"
echo "  • Restart: ${BLUE}docker restart sports2-admin${NC}"
echo "  • Status: ${BLUE}docker ps | grep sports2-admin${NC}"
echo ""
echo "To access the server:"
echo "  ${BLUE}ssh root@$SERVER_IP${NC}"
echo ""

# Check DNS propagation status
echo "Current DNS status:"
nslookup admin.theprogram1814.com | grep -A 1 "Name:" || echo "DNS still propagating..."
echo ""
