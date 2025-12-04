#!/bin/bash
# Run data collector with sleep prevention
# This script prevents your Mac from sleeping while collecting data

echo "🚀 Starting Market Data Collector with Sleep Prevention"
echo "======================================================"
echo ""
echo "This will prevent your Mac from sleeping while collecting data."
echo "Press Ctrl+C to stop (will also re-enable sleep)."
echo ""

# Prevent sleep using caffeinate
# -d: Prevent display from sleeping
# -i: Prevent system from idle sleeping
# -m: Prevent disk from idle sleeping
# -s: Prevent system from sleeping (only on AC power)
# -u: Prevent system from sleeping (even on battery)
caffeinate -d -i -m -s -u node collect_market_data.js

# When script exits, caffeinate will also stop (sleep re-enabled)




