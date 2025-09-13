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
