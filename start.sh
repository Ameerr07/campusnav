#!/bin/bash
# ═══════════════════════════════════════
# CampusNav — Start Server
# ═══════════════════════════════════════
echo ""
echo "╔══════════════════════════════════════╗"
echo "║   CampusNav · Sathyabama IST         ║"
echo "╚══════════════════════════════════════╝"
echo ""

# Check Python3
if ! command -v python3 &> /dev/null; then
    echo "❌  Python 3 not found. Please install Python 3.8+"
    exit 1
fi

# Check Flask
if ! python3 -c "import flask" 2>/dev/null; then
    echo "📦  Installing Flask..."
    pip3 install flask --break-system-packages -q
fi

echo "✅  Starting backend on http://localhost:4000"
echo "🌐  Open http://localhost:4000 in your browser"
echo "🔐  Admin login: password = admin123"
echo ""
echo "Press Ctrl+C to stop the server."
echo ""

cd "$(dirname "$0")/backend"
python3 server.py
