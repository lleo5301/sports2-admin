#!/bin/bash

# Sports2 Admin Dashboard - Build Script
echo "🔨 Building Sports2 Admin Dashboard..."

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

# Check if Node.js is installed
if ! command -v node &> /dev/null; then
    print_error "Node.js is not installed"
    exit 1
fi

# Check if npm is installed
if ! command -v npm &> /dev/null; then
    print_error "npm is not installed"
    exit 1
fi

# Install backend dependencies if needed
if [ ! -d "node_modules" ]; then
    print_info "Installing backend dependencies..."
    npm install
    if [ $? -eq 0 ]; then
        print_status "Backend dependencies installed"
    else
        print_error "Failed to install backend dependencies"
        exit 1
    fi
else
    print_status "Backend dependencies already installed"
fi

# Build frontend
print_info "Building frontend..."
cd frontend

# Install frontend dependencies if needed
if [ ! -d "node_modules" ]; then
    print_info "Installing frontend dependencies..."
    npm install
    if [ $? -eq 0 ]; then
        print_status "Frontend dependencies installed"
    else
        print_error "Failed to install frontend dependencies"
        exit 1
    fi
else
    print_status "Frontend dependencies already installed"
fi

# Build frontend
print_info "Running frontend build..."
npm run build

if [ $? -eq 0 ]; then
    print_status "Frontend built successfully"
else
    print_error "Frontend build failed"
    exit 1
fi

cd ..

# Check if .env file exists
if [ ! -f .env ]; then
    print_warning ".env file not found"
    if [ -f env.production ]; then
        print_info "Creating .env from production template..."
        cp env.production .env
        print_warning "Please edit .env with your configuration"
    elif [ -f env.example ]; then
        print_info "Creating .env from example template..."
        cp env.example .env
        print_warning "Please edit .env with your configuration"
    fi
else
    print_status ".env file exists"
fi

# Docker build
if command -v docker &> /dev/null; then
    print_info "Building Docker image..."
    
    # Use simple Dockerfile if it exists
    if [ -f "Dockerfile.simple" ]; then
        print_info "Using Dockerfile.simple for build..."
        docker build -f Dockerfile.simple -t sports2-admin-dashboard .
    else
        docker build -t sports2-admin-dashboard .
    fi
    
    if [ $? -eq 0 ]; then
        print_status "Docker image built successfully"
        echo ""
        print_info "To run the container:"
        echo "  docker run -d -p 3001:3001 --env-file .env sports2-admin-dashboard"
        echo ""
        print_info "Or use docker-compose:"
        echo "  docker-compose up -d"
    else
        print_error "Docker build failed"
        print_info "You can still run the application locally with:"
        echo "  npm start"
    fi
else
    print_warning "Docker not found. Skipping Docker build."
    print_info "You can run the application locally with:"
    echo "  npm start"
fi

echo ""
print_status "Build complete!"
echo ""
print_info "Next steps:"
echo "  1. Edit .env with your configuration"
echo "  2. Run database migrations: npm run db:migrate"
echo "  3. Start the application:"
echo "     - With Docker: docker-compose up -d"
echo "     - Without Docker: npm start"
