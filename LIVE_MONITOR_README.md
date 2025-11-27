# Live Market Monitor

## Overview

The Live Market Monitor continuously tracks BTC markets and updates all data every 5 seconds. It provides real-time analysis of:
- Market ID and URL
- Price to Beat (Chainlink opening price)
- Current Prices (Chainlink primary, Binance reference)
- Live Odds (UP/DOWN probabilities)
- Time Remaining
- Token IDs
- Market Statistics

## Usage

### Standalone Script
```bash
node live_market_monitor.js
```

This will:
- Find the latest live 15-minute BTC market
- Update all data every 5 seconds
- Display a formatted dashboard
- Press Ctrl+C to stop

### Programmatic Usage
```javascript
const LiveMarketMonitor = require('./src/polymarket/live_monitor');

const monitor = new LiveMarketMonitor(5000); // 5 second updates

// Register callback for updates
monitor.onUpdate((data) => {
  console.log('Price:', data.chainlinkPrice.price);
  console.log('Odds UP:', data.odds.up);
  // ... process data
});

// Start monitoring
monitor.start();

// Stop monitoring
monitor.stop();
```

## Features

### Optimizations
- **Market Discovery Caching**: Markets are cached for 60 seconds to avoid repeated API calls
- **Parallel Fetching**: Chainlink price, Binance price, and market data are fetched in parallel
- **Opening Price Caching**: Opening price is cached per market (only fetched once per market)
- **Smart Market Refresh**: Only re-discovers markets when current market expires or cache expires

### Data Sources
1. **Price to Beat**: Scraped from Polymarket website (Chainlink price)
2. **Current Price**: Chainlink (primary) + Binance (reference)
3. **Odds**: From Polymarket API `outcomePrices` (fallback when orderbook unavailable)
4. **Market Data**: From Polymarket Gamma API

## Integration with Bot

The `LiveMarketMonitor` can be integrated into the main bot loop (`src/index.js`) to provide continuous market data for trading decisions.

## Performance

- Update Interval: 5 seconds (configurable)
- Typical Update Duration: 1-3 seconds
- Market Discovery: Cached for 60 seconds
- Opening Price: Cached per market (until market changes)

