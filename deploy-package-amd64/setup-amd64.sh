#!/bin/bash

echo "🚀 Setting up Sports2 Admin Dashboard (AMD64)..."
echo ""

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

# Load the Docker image
echo "Loading AMD64 Docker image..."
gunzip -c admin-dashboard-amd64.tar.gz | docker load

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
    sports2-admin-dashboard:amd64

# Wait for container to start
sleep 10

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
        echo "Health response:"
        curl -s http://localhost:3001/health | python3 -m json.tool 2>/dev/null || curl -s http://localhost:3001/health
    else
        echo -e "${RED}⚠️  Health check failed${NC}"
    fi
else
    echo -e "${RED}❌ Container failed to start${NC}"
    docker logs sports2-admin
    exit 1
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
