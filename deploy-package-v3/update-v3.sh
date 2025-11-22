#!/bin/bash

echo "🔄 Updating Sports2 Admin Dashboard (v3 - Fixed Headers)..."

# Load the new Docker image
echo "Loading updated Docker image..."
gunzip -c admin-dashboard-amd64-v3.tar.gz | docker load

# Stop and remove existing container
docker stop sports2-admin 2>/dev/null
docker rm sports2-admin 2>/dev/null

# Run the updated container
echo "Starting updated Sports2 Admin Dashboard..."
docker run -d \
    --name sports2-admin \
    --restart unless-stopped \
    -p 3001:3001 \
    -p 8080:3001 \
    --env-file .env \
    -v /var/log/sports2-admin:/app/logs \
    -v /var/lib/sports2-admin/uploads:/app/uploads \
    sports2-admin-dashboard:amd64-v3

sleep 5

# Check status
if docker ps | grep sports2-admin > /dev/null; then
    echo "✅ Container updated and running"
    echo ""
    echo "Testing endpoints..."
    curl -s http://localhost:3001/health | python3 -m json.tool 2>/dev/null || curl -s http://localhost:3001/health
    echo ""
    echo "Testing headers (should be fixed now):"
    curl -s -I http://localhost:3001/ | grep -E "(Cross-Origin|Origin-Agent|Content-Security)" || echo "Headers look good!"
else
    echo "❌ Update failed"
    docker logs sports2-admin
fi
