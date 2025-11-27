# Interactive Live Market Monitor

## Overview

The interactive monitor allows you to select a specific timeframe and market to monitor, rather than automatically discovering all markets.

## Usage

Run the interactive monitor:

```bash
node live_market_monitor_interactive.js
```

## Features

1. **Timeframe Selection**: Choose from:
   - 15 minutes (15m)
   - 1 hour (1h)
   - 4 hours (4h)
   - Daily
   - Weekly
   - Monthly

2. **Market Selection**: 
   - Automatically selects the earliest closing market (soonest end date)
   - If multiple markets found, shows a list but auto-selects the earliest one
   - No manual selection needed - always picks the market that closes soonest

3. **Live Monitoring**:
   - Updates every 5 seconds
   - Shows static data (market info, opening price) once
   - Updates dynamic data (odds, prices, time remaining) every 5 seconds
   - Press Ctrl+C to stop

## Example Flow

```
🚀 Interactive Live Market Monitor
===================================

📊 Select Market Timeframe:
  1. 15 minutes (15m)
  2. 1 hour (1h)
  3. 4 hours (4h)
  4. Daily
  5. Weekly
  6. Monthly

Enter choice (1-6): 1

🔍 Finding live 15m BTC markets...

✅ Found 3 live markets:

  [1] Will BTC be above $91,000 at 3:00 PM ET on November 27?
      End: 11/27/2024, 3:15:00 PM ET
      URL: https://polymarket.com/event/btc-updown-15m-1732731300

  [2] Will BTC be above $91,000 at 3:15 PM ET on November 27?
      End: 11/27/2024, 3:30:00 PM ET
      URL: https://polymarket.com/event/btc-updown-15m-1732732200

  [3] Will BTC be above $91,000 at 3:30 PM ET on November 27?
      End: 11/27/2024, 3:45:00 PM ET
      URL: https://polymarket.com/event/btc-updown-15m-1732733100

📌 Selected: Earliest closing market (ends soonest)

✅ Selected market: Will BTC be above $91,000 at 3:00 PM ET on November 27?
   End Time: 11/27/2024, 3:15:00 PM ET
   URL: https://polymarket.com/event/btc-updown-15m-1732731300

Starting monitor... Press Ctrl+C to stop.
```

## Programmatic Usage

You can also use the monitor programmatically:

```javascript
const LiveMarketMonitor = require('./src/polymarket/live_monitor');
const { findMarketsByTimeframe } = require('./src/polymarket/market_monitor');

// Find markets for a specific timeframe
const markets = await findMarketsByTimeframe('15m');
const selectedMarket = markets[0]; // Pick latest

// Create monitor with specific market
const monitor = new LiveMarketMonitor(5000, '15m', selectedMarket);

monitor.onUpdate((data) => {
  console.log('Market:', data.question);
  console.log('Odds UP:', data.odds.up);
  console.log('Current Price:', data.chainlinkPrice.price);
});

monitor.start();
```

## Benefits

- **Faster startup**: Only searches for markets of the selected timeframe
- **User control**: Choose exactly which market to monitor
- **Efficient**: No need to discover all markets upfront
- **Focused**: Monitor only what you care about

