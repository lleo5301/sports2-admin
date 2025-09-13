#!/bin/bash

# Sports2 Admin Dashboard Setup Script
echo "🚀 Setting up Sports2 Admin Dashboard..."

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Function to print colored output
print_status() {
    echo -e "${GREEN}✅ $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠️  $1${NC}"
}

print_error() {
    echo -e "${RED}❌ $1${NC}"
}

# Check if Node.js is installed
if ! command -v node &> /dev/null; then
    print_error "Node.js is not installed. Please install Node.js 18+ first."
    exit 1
fi

# Check Node.js version
NODE_VERSION=$(node -v | cut -d'v' -f2 | cut -d'.' -f1)
if [ "$NODE_VERSION" -lt 18 ]; then
    print_error "Node.js version 18 or higher is required. Current version: $(node -v)"
    exit 1
fi

print_status "Node.js version: $(node -v)"

# Check if npm is installed
if ! command -v npm &> /dev/null; then
    print_error "npm is not installed."
    exit 1
fi

print_status "npm version: $(npm -v)"

# Install backend dependencies
echo "📦 Installing backend dependencies..."
npm install
if [ $? -eq 0 ]; then
    print_status "Backend dependencies installed"
else
    print_error "Failed to install backend dependencies"
    exit 1
fi

# Install frontend dependencies
echo "📦 Installing frontend dependencies..."
cd frontend
npm install
if [ $? -eq 0 ]; then
    print_status "Frontend dependencies installed"
else
    print_error "Failed to install frontend dependencies"
    exit 1
fi

cd ..

# Check if .env file exists
if [ ! -f .env ]; then
    print_warning ".env file not found. Creating from template..."
    cp env.example .env
    print_status "Created .env file from template"
    print_warning "Please edit .env file with your configuration before starting the server"
else
    print_status ".env file exists"
fi

# Check if PostgreSQL is available
if command -v psql &> /dev/null; then
    print_status "PostgreSQL client found"
else
    print_warning "PostgreSQL client not found. Make sure PostgreSQL is installed and accessible."
fi

echo ""
echo "🎉 Setup completed!"
echo ""
echo "📋 Next steps:"
echo "1. Edit .env file with your database configuration"
echo "2. Create the admin database:"
echo "   npm run db:create"
echo "3. Run database migrations:"
echo "   npm run db:migrate"
echo "4. Seed initial admin user:"
echo "   npm run db:seed"
echo "5. Start the development server:"
echo "   npm run dev"
echo ""
echo "🌐 The admin dashboard will be available at:"
echo "   Backend API: http://localhost:3001"
echo "   Frontend: http://localhost:3000"
echo ""
echo "🔑 Default admin credentials (change after first login):"
echo "   Email: admin@sports2.com"
echo "   Password: admin123!"
echo ""
echo "📚 For more information, see README.md"
