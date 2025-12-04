#!/bin/bash
# Start Market Data Collector for 24+ Hour Collection
# This script prevents sleep and ensures continuous collection

echo "🚀 Starting 24+ Hour Market Data Collection"
echo "============================================"
echo ""
echo "This will:"
echo "  ✓ Prevent your Mac from sleeping"
echo "  ✓ Start the data collector"
echo "  ✓ Keep running until you stop it (Ctrl+C)"
echo ""
echo "Press Ctrl+C to stop (will re-enable sleep)"
echo ""

# Prevent sleep using caffeinate
# -d: Prevent display from sleeping
# -i: Prevent system from idle sleeping  
# -m: Prevent disk from idle sleeping
# -s: Prevent system from sleeping (only on AC power)
# -u: Prevent system from sleeping (even on battery)
# -w: Wait for the process to exit
caffeinate -d -i -m -s -u -w $$

# Start collector (this will run until caffeinate is stopped)
node collect_market_data.js




