#!/bin/bash
# Restart collector with updated code

echo "🔄 Restarting Market Data Collector with Updated Code"
echo "======================================================"
echo ""

# Stop and delete old process
echo "Stopping old collector..."
pm2 stop market-collector 2>/dev/null
pm2 delete market-collector 2>/dev/null

# Start with new code
echo "Starting with updated code..."
pm2 start collect_market_data.js --name "market-collector"

# Save PM2 configuration
pm2 save

echo ""
echo "✅ Collector restarted!"
echo ""
echo "Check status:"
echo "  pm2 list"
echo ""
echo "View logs:"
echo "  pm2 logs market-collector"
echo ""
echo "Monitor:"
echo "  pm2 monit"
