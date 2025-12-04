#!/bin/bash
# Start Market Data Collector with PM2 for 24+ Hour Collection
# This runs in background and prevents sleep

echo "🚀 Starting 24+ Hour Market Data Collection (PM2 + Sleep Prevention)"
echo "====================================================================="
echo ""

# Check if PM2 is installed
if ! command -v pm2 &> /dev/null; then
    echo "❌ PM2 not found. Installing..."
    npm install -g pm2
fi

# Stop and delete old process if exists
echo "🔄 Restarting collector..."
pm2 stop market-collector 2>/dev/null
pm2 delete market-collector 2>/dev/null

# Start collector with PM2
echo "▶️  Starting collector..."
pm2 start collect_market_data.js --name "market-collector"

# Save PM2 configuration
pm2 save

echo ""
echo "✅ Collector started with PM2!"
echo ""

# Start caffeinate to prevent sleep
echo "🔋 Starting sleep prevention..."
caffeinate -d -i -m -s -u &
CAFFEINATE_PID=$!

echo "✅ Sleep prevention active (PID: $CAFFEINATE_PID)"
echo ""
echo "📊 Monitor collection:"
echo "   pm2 logs market-collector"
echo "   pm2 monit"
echo ""
echo "📁 Data location:"
echo "   logs/market_data/$(date +%Y-%m-%d)/"
echo ""
echo "🛑 To stop:"
echo "   pm2 stop market-collector"
echo "   kill $CAFFEINATE_PID  # Stop sleep prevention"
echo ""

# Keep script running
wait $CAFFEINATE_PID




