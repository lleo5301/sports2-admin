#!/bin/bash

# Deploy Sports2 Admin Dashboard using secrets from vault
echo "🚀 Deploying with secrets from vault..."

VAULT_DIR="$HOME/.sports2-vault"
VAULT_SCRIPT="$VAULT_DIR/manage-vault.sh"

if [ ! -f "$VAULT_SCRIPT" ]; then
    echo "❌ Vault not found. Run scripts/vault-setup.sh first."
    exit 1
fi

# Generate .env from vault
echo "🔐 Loading secrets from vault..."
"$VAULT_SCRIPT" env

if [ ! -f ".env" ]; then
    echo "❌ Failed to generate .env file from vault"
    exit 1
fi

echo "✅ Secrets loaded from vault"

# Run deployment
echo "🚀 Starting deployment..."
./deploy.sh

# Clean up .env file for security (optional)
read -p "Remove .env file after deployment? (y/N): " -n 1 -r
echo
if [[ $REPLY =~ ^[Yy]$ ]]; then
    rm .env
    echo "✅ .env file removed for security"
fi
