#!/bin/bash

# Sports2 Admin Dashboard Development Start Script
echo "🚀 Starting Sports2 Admin Dashboard in development mode..."

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

print_status() {
    echo -e "${GREEN}✅ $1${NC}"
}

print_info() {
    echo -e "${YELLOW}ℹ️  $1${NC}"
}

# Check if .env file exists
if [ ! -f .env ]; then
    echo "❌ .env file not found. Please run setup.sh first or copy env.example to .env"
    exit 1
fi

# Function to start backend
start_backend() {
    print_info "Starting backend server on port 3001..."
    npm run dev &
    BACKEND_PID=$!
    echo $BACKEND_PID > .backend.pid
}

# Function to start frontend
start_frontend() {
    print_info "Starting frontend server on port 3000..."
    cd frontend
    npm run dev &
    FRONTEND_PID=$!
    echo $FRONTEND_PID > ../.frontend.pid
    cd ..
}

# Function to cleanup on exit
cleanup() {
    print_info "Shutting down servers..."
    if [ -f .backend.pid ]; then
        kill $(cat .backend.pid) 2>/dev/null
        rm .backend.pid
    fi
    if [ -f .frontend.pid ]; then
        kill $(cat .frontend.pid) 2>/dev/null
        rm .frontend.pid
    fi
    exit 0
}

# Set up signal handlers
trap cleanup SIGINT SIGTERM

# Start both servers
start_backend
sleep 2
start_frontend

print_status "Both servers started!"
echo ""
echo "🌐 Admin Dashboard URLs:"
echo "   Frontend: http://localhost:3000"
echo "   Backend API: http://localhost:3001"
echo "   Health Check: http://localhost:3001/health"
echo ""
echo "🔑 Default admin credentials:"
echo "   Email: admin@sports2.com"
echo "   Password: admin123!"
echo ""
echo "Press Ctrl+C to stop both servers"

# Wait for both processes
wait
