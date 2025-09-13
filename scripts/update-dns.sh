#!/bin/bash

# Digital Ocean DNS Update Script for admin.theprogram1814.com
echo "🌐 Updating Digital Ocean DNS A record for admin.theprogram1814.com..."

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

# Check if required parameters are provided
if [ -z "$DO_API_TOKEN" ]; then
    print_error "Digital Ocean API token not found"
    print_info "Please set DO_API_TOKEN environment variable:"
    echo "export DO_API_TOKEN='your-digital-ocean-api-token'"
    exit 1
fi

if [ -z "$SERVER_IP" ]; then
    print_error "Server IP address not provided"
    print_info "Usage: SERVER_IP='your.server.ip' ./update-dns.sh"
    print_info "Or set SERVER_IP environment variable"
    exit 1
fi

DOMAIN="theprogram1814.com"
SUBDOMAIN="admin"
RECORD_NAME="admin.theprogram1814.com"

print_info "Domain: $DOMAIN"
print_info "Subdomain: $SUBDOMAIN"
print_info "Target IP: $SERVER_IP"

# Get existing DNS records
print_info "Fetching existing DNS records..."
EXISTING_RECORDS=$(curl -s -X GET \
  "https://api.digitalocean.com/v2/domains/$DOMAIN/records" \
  -H "Authorization: Bearer $DO_API_TOKEN" \
  -H "Content-Type: application/json")

if [ $? -ne 0 ]; then
    print_error "Failed to fetch DNS records"
    exit 1
fi

# Check if the subdomain record already exists
RECORD_ID=$(echo "$EXISTING_RECORDS" | jq -r ".domain_records[] | select(.name == \"$SUBDOMAIN\" and .type == \"A\") | .id")

if [ "$RECORD_ID" != "null" ] && [ -n "$RECORD_ID" ]; then
    print_info "Found existing A record with ID: $RECORD_ID"
    print_info "Updating existing record..."
    
    # Update existing record
    RESPONSE=$(curl -s -X PUT \
      "https://api.digitalocean.com/v2/domains/$DOMAIN/records/$RECORD_ID" \
      -H "Authorization: Bearer $DO_API_TOKEN" \
      -H "Content-Type: application/json" \
      -d "{
        \"type\": \"A\",
        \"name\": \"$SUBDOMAIN\",
        \"data\": \"$SERVER_IP\",
        \"ttl\": 300
      }")
    
    if echo "$RESPONSE" | jq -e '.domain_record' > /dev/null; then
        print_status "DNS A record updated successfully"
        echo "  Record: $RECORD_NAME → $SERVER_IP"
        echo "  TTL: 300 seconds"
    else
        print_error "Failed to update DNS record"
        echo "Response: $RESPONSE"
        exit 1
    fi
else
    print_info "No existing A record found. Creating new record..."
    
    # Create new record
    RESPONSE=$(curl -s -X POST \
      "https://api.digitalocean.com/v2/domains/$DOMAIN/records" \
      -H "Authorization: Bearer $DO_API_TOKEN" \
      -H "Content-Type: application/json" \
      -d "{
        \"type\": \"A\",
        \"name\": \"$SUBDOMAIN\",
        \"data\": \"$SERVER_IP\",
        \"ttl\": 300
      }")
    
    if echo "$RESPONSE" | jq -e '.domain_record' > /dev/null; then
        NEW_RECORD_ID=$(echo "$RESPONSE" | jq -r '.domain_record.id')
        print_status "DNS A record created successfully"
        echo "  Record ID: $NEW_RECORD_ID"
        echo "  Record: $RECORD_NAME → $SERVER_IP"
        echo "  TTL: 300 seconds"
    else
        print_error "Failed to create DNS record"
        echo "Response: $RESPONSE"
        exit 1
    fi
fi

# Verify the record
print_info "Verifying DNS record..."
sleep 2

VERIFY_RESPONSE=$(curl -s -X GET \
  "https://api.digitalocean.com/v2/domains/$DOMAIN/records" \
  -H "Authorization: Bearer $DO_API_TOKEN" \
  -H "Content-Type: application/json")

CURRENT_IP=$(echo "$VERIFY_RESPONSE" | jq -r ".domain_records[] | select(.name == \"$SUBDOMAIN\" and .type == \"A\") | .data")

if [ "$CURRENT_IP" = "$SERVER_IP" ]; then
    print_status "DNS record verification successful"
    echo "  $RECORD_NAME resolves to $CURRENT_IP"
else
    print_warning "DNS record verification failed or still propagating"
    echo "  Expected: $SERVER_IP"
    echo "  Current: $CURRENT_IP"
fi

echo ""
print_info "DNS propagation may take a few minutes"
print_info "You can check DNS propagation with:"
echo "  dig admin.theprogram1814.com"
echo "  nslookup admin.theprogram1814.com"
echo ""
print_status "DNS update completed!"
