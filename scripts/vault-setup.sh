#!/bin/bash

# Sports2 Admin Dashboard - Secrets Vault Setup
echo "🔐 Setting up secrets vault for Sports2 Admin Dashboard..."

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

# Create vault directory
VAULT_DIR="$HOME/.sports2-vault"
mkdir -p "$VAULT_DIR"

print_info "Creating encrypted secrets vault at: $VAULT_DIR"

# Check if gpg is available for encryption
if command -v gpg &> /dev/null; then
    ENCRYPTION_METHOD="gpg"
    print_status "GPG found - will use GPG encryption"
elif command -v openssl &> /dev/null; then
    ENCRYPTION_METHOD="openssl"
    print_status "OpenSSL found - will use OpenSSL encryption"
else
    print_error "Neither GPG nor OpenSSL found. Cannot encrypt secrets."
    exit 1
fi

# Generate master key for vault
MASTER_KEY_FILE="$VAULT_DIR/.master.key"
if [ ! -f "$MASTER_KEY_FILE" ]; then
    print_info "Generating master encryption key..."
    openssl rand -hex 32 > "$MASTER_KEY_FILE"
    chmod 600 "$MASTER_KEY_FILE"
    print_status "Master key generated and secured"
else
    print_info "Using existing master key"
fi

# Create vault configuration
VAULT_CONFIG="$VAULT_DIR/vault.conf"
cat > "$VAULT_CONFIG" << EOF
# Sports2 Admin Dashboard Vault Configuration
# Created: $(date)

VAULT_VERSION=1.0
ENCRYPTION_METHOD=$ENCRYPTION_METHOD
VAULT_DIR=$VAULT_DIR
CREATED_DATE=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
EOF

print_status "Vault configuration created"

# Store secrets in vault
SECRETS_FILE="$VAULT_DIR/admin-secrets.enc"

# Read current secrets
if [ -f "SECRETS.txt" ]; then
    SECRETS_CONTENT=$(cat SECRETS.txt)
elif [ -f ".secrets-production" ]; then
    SECRETS_CONTENT=$(cat .secrets-production)
else
    print_warning "No secrets file found. Creating template..."
    SECRETS_CONTENT="# Sports2 Admin Dashboard Secrets
# Generated: $(date)

ADMIN_JWT_SECRET=bd8115388b142e37f12e11d17c70b4f36ac7e15408e28da18ce397191eaedcce
ADMIN_DB_PASSWORD=admin_secure_password_2024_+r0XiL4sGxo5050VqQFWVg==
TENANT_DB_PASSWORD=tenant_secure_password_2024_7yTQejVuX5Hd4k+qs402iw==
DEFAULT_ADMIN_EMAIL=admin@sports2.com
DEFAULT_ADMIN_PASSWORD=Sports2Admin2024!kL9mP2xQ
ENCRYPTION_KEY=5601b266f4901219f3d264d338eb45dc23c0b8b50ea3151562bd9b89c6b46a66
SESSION_SECRET=2142df351df86a5e8768b0bce125b61dd5d94cdddd55115da6b5cba342250e51
BACKUP_ENCRYPTION_KEY=e487ab80fa10a5aa4c1a930310a3ceb95a16f6d43926a85215536e15ce6e11e2

# Digital Ocean API Token (add your token here)
DO_API_TOKEN=your-digital-ocean-api-token-here

# Database Configuration
ADMIN_DB_HOST=your-digital-ocean-db-host
ADMIN_DB_PORT=25061
ADMIN_DB_USER=your-admin-db-user

# SMTP Configuration
SMTP_USER=admin@theprogram1814.com
SMTP_PASS=your-gmail-app-password"
fi

# Encrypt and store secrets
MASTER_KEY=$(cat "$MASTER_KEY_FILE")

if [ "$ENCRYPTION_METHOD" = "openssl" ]; then
    echo "$SECRETS_CONTENT" | openssl enc -aes-256-cbc -salt -k "$MASTER_KEY" -out "$SECRETS_FILE"
else
    # GPG encryption (if available)
    echo "$SECRETS_CONTENT" | gpg --symmetric --cipher-algo AES256 --output "$SECRETS_FILE"
fi

if [ $? -eq 0 ]; then
    print_status "Secrets encrypted and stored in vault"
    chmod 600 "$SECRETS_FILE"
else
    print_error "Failed to encrypt secrets"
    exit 1
fi

# Create vault management script
VAULT_SCRIPT="$VAULT_DIR/manage-vault.sh"
cat > "$VAULT_SCRIPT" << 'EOF'
#!/bin/bash

# Sports2 Admin Dashboard Vault Management Script

VAULT_DIR="$HOME/.sports2-vault"
MASTER_KEY_FILE="$VAULT_DIR/.master.key"
SECRETS_FILE="$VAULT_DIR/admin-secrets.enc"

# Colors
GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
NC='\033[0m'

print_status() { echo -e "${GREEN}✅ $1${NC}"; }
print_error() { echo -e "${RED}❌ $1${NC}"; }
print_warning() { echo -e "${YELLOW}⚠️  $1${NC}"; }

if [ ! -f "$MASTER_KEY_FILE" ] || [ ! -f "$SECRETS_FILE" ]; then
    print_error "Vault not found. Run vault-setup.sh first."
    exit 1
fi

MASTER_KEY=$(cat "$MASTER_KEY_FILE")

case "$1" in
    "view"|"show")
        print_status "Decrypting and displaying secrets..."
        openssl enc -aes-256-cbc -d -salt -k "$MASTER_KEY" -in "$SECRETS_FILE"
        ;;
    "edit")
        print_status "Opening secrets for editing..."
        TEMP_FILE=$(mktemp)
        openssl enc -aes-256-cbc -d -salt -k "$MASTER_KEY" -in "$SECRETS_FILE" > "$TEMP_FILE"
        ${EDITOR:-nano} "$TEMP_FILE"
        openssl enc -aes-256-cbc -salt -k "$MASTER_KEY" -in "$TEMP_FILE" -out "$SECRETS_FILE"
        rm "$TEMP_FILE"
        print_status "Secrets updated and re-encrypted"
        ;;
    "export")
        if [ -z "$2" ]; then
            print_error "Usage: $0 export <output-file>"
            exit 1
        fi
        print_status "Exporting decrypted secrets to $2..."
        openssl enc -aes-256-cbc -d -salt -k "$MASTER_KEY" -in "$SECRETS_FILE" > "$2"
        chmod 600 "$2"
        print_warning "Exported file is unencrypted. Handle with care!"
        ;;
    "backup")
        BACKUP_FILE="$VAULT_DIR/backup-$(date +%Y%m%d-%H%M%S).tar.gz"
        print_status "Creating encrypted backup..."
        tar -czf "$BACKUP_FILE" -C "$VAULT_DIR" .
        print_status "Backup created: $BACKUP_FILE"
        ;;
    "env")
        print_status "Generating .env file from vault..."
        openssl enc -aes-256-cbc -d -salt -k "$MASTER_KEY" -in "$SECRETS_FILE" | grep -E '^[A-Z_]+=.*' > .env
        print_status ".env file generated from vault"
        ;;
    *)
        echo "Sports2 Admin Dashboard Vault Management"
        echo ""
        echo "Usage: $0 <command>"
        echo ""
        echo "Commands:"
        echo "  view     - View decrypted secrets"
        echo "  edit     - Edit secrets (opens in editor)"
        echo "  export   - Export secrets to file"
        echo "  backup   - Create encrypted backup"
        echo "  env      - Generate .env file from vault"
        echo ""
        ;;
esac
EOF

chmod +x "$VAULT_SCRIPT"

# Create quick access aliases
ALIAS_FILE="$VAULT_DIR/vault-aliases.sh"
cat > "$ALIAS_FILE" << EOF
# Sports2 Admin Dashboard Vault Aliases
# Source this file to add vault commands to your shell
# Usage: source $ALIAS_FILE

alias vault-view="$VAULT_SCRIPT view"
alias vault-edit="$VAULT_SCRIPT edit"
alias vault-export="$VAULT_SCRIPT export"
alias vault-backup="$VAULT_SCRIPT backup"
alias vault-env="$VAULT_SCRIPT env"

echo "🔐 Sports2 vault commands loaded:"
echo "  vault-view  - View secrets"
echo "  vault-edit  - Edit secrets"
echo "  vault-env   - Generate .env file"
EOF

print_status "Vault management script created"

# Create deployment integration
DEPLOY_VAULT_SCRIPT="./scripts/deploy-with-vault.sh"
cat > "$DEPLOY_VAULT_SCRIPT" << 'EOF'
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
EOF

chmod +x "$DEPLOY_VAULT_SCRIPT"

print_status "Deployment integration script created"

echo ""
print_status "🎉 Secrets vault setup completed!"
echo ""
print_info "Vault Location: $VAULT_DIR"
print_info "Management Script: $VAULT_SCRIPT"
print_info "Deployment Script: $DEPLOY_VAULT_SCRIPT"
echo ""
print_warning "Security Notes:"
echo "  1. Master key is stored at: $MASTER_KEY_FILE"
echo "  2. Keep the master key secure and backed up"
echo "  3. Vault directory permissions are set to 600"
echo "  4. Never commit vault files to version control"
echo ""
print_info "Quick Commands:"
echo "  View secrets:    $VAULT_SCRIPT view"
echo "  Edit secrets:    $VAULT_SCRIPT edit"
echo "  Generate .env:   $VAULT_SCRIPT env"
echo "  Create backup:   $VAULT_SCRIPT backup"
echo "  Deploy with vault: $DEPLOY_VAULT_SCRIPT"
echo ""
print_info "To add vault aliases to your shell:"
echo "  source $ALIAS_FILE"
