# BTC Market Monitor - Comprehensive Guide

## Overview

The BTC Market Monitor is a comprehensive system that continuously discovers, tracks, and updates ALL live BTC markets on Polymarket. It extracts complete market metadata including:

- **Market Identification**: Market ID, question, slug
- **Timing**: Start date, end date, period (1m, 5m, 15m, 1h, etc.), time remaining
- **Price Data**: Strike price (price to beat)
- **Token IDs**: UP token ID and DOWN token ID
- **Live Odds**: Current probability for UP and DOWN outcomes
- **Orderbook Data**: Full orderbook with bids/asks for both tokens
- **Best Bid/Ask**: Current best bid and ask prices with sizes

## Setup

### 1. Environment Configuration

Create a `.env` file in the project root (or use `config/secrets.env`):

```env
# Polygon Private Key (required for CLOB client)
PRIVATE_KEY=your_polygon_private_key_here

# Optional API keys
POLYMARKET_API_KEY=
BINANCE_API_KEY=
BINANCE_SECRET_KEY=
```

**Important**: The `.env` file is gitignored for security. Never commit private keys!

### 2. Install Dependencies

```bash
npm install
```

## Usage

### Option 1: Run Continuous Monitor (CLI)

Start the monitor with live updates:

```bash
node src/polymarket/market_monitor_cli.js
```

This will:
- Discover all BTC markets
- Update every 30 seconds
- Display top 5 markets sorted by time remaining
- Show live odds, strike prices, and orderbook data

Press `Ctrl+C` to stop.

### Option 2: Test Script

Run the test script to verify everything works:

```bash
node test_market_monitor.js
```

This will:
- Test market discovery
- Extract data for sample markets
- Test the monitor class
- Display comprehensive statistics

### Option 3: Use in Your Code

```javascript
const { BTCMarketMonitor } = require('./src/polymarket/market_monitor');

// Create monitor instance
const monitor = new BTCMarketMonitor();

// Set up callback for updates
monitor.onUpdate((markets) => {
  console.log(`Found ${markets.length} live markets`);
  
  markets.forEach(market => {
    console.log(`Market: ${market.question}`);
    console.log(`  Strike: $${market.strikePrice}`);
    console.log(`  Odds UP: ${(market.odds.up * 100).toFixed(2)}%`);
    console.log(`  Time Remaining: ${market.timeRemaining.formatted}`);
  });
});

// Start monitoring (updates every 30 seconds)
await monitor.start(30000);

// Get all markets at any time
const allMarkets = monitor.getAllMarkets();

// Get specific market
const market = monitor.getMarket('condition_id_here');

// Get only live markets
const liveMarkets = monitor.getLiveMarkets();

// Stop monitoring
monitor.stop();
```

## Market Data Structure

Each market object contains:

```javascript
{
  // Basic Info
  marketId: "0x123...",           // Condition ID
  question: "Will BTC be above $50,000?",  // Market question
  slug: "btc-above-50000",        // Market slug
  active: true,                   // Is market active
  
  // Timing
  startDate: "2024-01-01T00:00:00Z",
  endDate: "2024-01-01T00:15:00Z",
  period: "15m",                  // Market duration
  timeRemaining: {
    expired: false,
    ms: 900000,
    seconds: 900,
    minutes: 15,
    hours: 0,
    formatted: "0h 15m 0s"
  },
  
  // Price
  strikePrice: 50000,             // Price to beat (null if not found)
  
  // Token IDs
  tokenIds: { upTokenId: 0, downTokenId: 1 },
  upTokenId: 0,                   // Token ID for UP outcome
  downTokenId: 1,                 // Token ID for DOWN outcome
  
  // Live Odds (probabilities 0-1)
  odds: {
    up: 0.65,                     // Probability of UP
    down: 0.35                    // Probability of DOWN
  },
  
  // Best Bid/Ask
  bestBidAsk: {
    up: {
      bid: 0.64,                  // Best bid price
      ask: 0.66,                  // Best ask price
      bidSize: 1000,              // Bid size
      askSize: 500                 // Ask size
    },
    down: { ... }
  },
  
  // Full Orderbooks
  orderbooks: {
    up: {
      bids: [{ price: 0.64, size: 1000 }, ...],
      asks: [{ price: 0.66, size: 500 }, ...],
      timestamp: 1234567890
    },
    down: { ... }
  },
  
  // Market Stats
  liquidity: 50000,               // Total liquidity
  volume: 100000,                  // Total volume
  
  // Metadata
  lastUpdated: 1234567890         // Last update timestamp
}
```

## API Functions

### `findAllBTCMarkets()`

Finds all BTC-related markets from Polymarket API.

```javascript
const markets = await findAllBTCMarkets();
// Returns: Array of raw market objects
```

### `getMarketData(market)`

Extracts comprehensive data for a single market.

```javascript
const data = await getMarketData(market);
// Returns: Complete market data object
```

### `getAllBTCMarketData()`

Gets comprehensive data for all BTC markets.

```javascript
const allData = await getAllBTCMarketData();
// Returns: Array of complete market data objects
```

### `BTCMarketMonitor` Class

Continuous monitoring class with methods:

- `start(updateFrequencyMs)` - Start monitoring
- `stop()` - Stop monitoring
- `update()` - Manually trigger update
- `getAllMarkets()` - Get all tracked markets
- `getMarket(marketId)` - Get specific market
- `getLiveMarkets()` - Get only live (non-expired) markets
- `onUpdate(callback)` - Set callback for updates

## Example Use Cases

### 1. Find Markets Ending Soon

```javascript
const liveMarkets = monitor.getLiveMarkets();
const endingSoon = liveMarkets
  .filter(m => m.timeRemaining && m.timeRemaining.minutes < 5)
  .sort((a, b) => a.timeRemaining.ms - b.timeRemaining.ms);
```

### 2. Find Markets with High Edge

```javascript
const markets = monitor.getAllMarkets();
const highEdgeMarkets = markets.filter(m => {
  // Your model predicts 70% UP, market says 50%
  const yourPrediction = 0.70;
  const marketOdds = m.odds.up;
  const edge = yourPrediction - marketOdds;
  return edge > 0.10; // 10%+ edge
});
```

### 3. Monitor Specific Strike Prices

```javascript
const targetStrike = 50000;
const markets = monitor.getAllMarkets();
const matchingMarkets = markets.filter(m => 
  m.strikePrice && Math.abs(m.strikePrice - targetStrike) < 1000
);
```

### 4. Get Orderbook Depth

```javascript
const market = monitor.getMarket('condition_id');
const orderbook = market.orderbooks.up;

// Calculate total bid volume
const totalBidVolume = orderbook.bids.reduce((sum, bid) => sum + bid.size, 0);
const totalAskVolume = orderbook.asks.reduce((sum, ask) => sum + ask.size, 0);
```

## Configuration

### Update Frequency

Change how often markets are updated:

```javascript
monitor.start(60000); // Update every 60 seconds
```

### Filter Markets

Modify `findAllBTCMarkets()` to filter by:
- Time period (15m, 1h, etc.)
- Strike price range
- Liquidity threshold
- Volume threshold

## Troubleshooting

### Issue: "No markets found"

**Solutions**:
- Check internet connection
- Verify Polymarket API is accessible
- Check if BTC markets exist on Polymarket
- Review market filtering logic

### Issue: "CLOB initialization failed"

**Solutions**:
- Verify `PRIVATE_KEY` is set in `.env` or `config/secrets.env`
- Ensure private key is valid Polygon wallet key
- Check that `@polymarket/clob-client` package is installed

### Issue: "Empty orderbook"

**Solutions**:
- Market may have no liquidity
- Market might be closed
- Token ID might be incorrect
- Wait for next update cycle

### Issue: "Strike price not found"

**Solutions**:
- Strike price parsing relies on question text
- Some markets may not have explicit strike prices
- Check `market.question` for price information

## Performance

- **Market Discovery**: ~5-10 seconds for all BTC markets
- **Data Extraction**: ~100-200ms per market
- **Full Update**: ~30-60 seconds for 50 markets
- **Memory Usage**: ~10-20MB per 100 markets

## Rate Limiting

The monitor includes delays to avoid rate limiting:
- 100ms delay between market data requests
- 200ms delay in test scripts
- Adjustable update frequency

If you encounter rate limits, increase delays or reduce update frequency.

## Integration with Module 2

The market monitor provides `marketOdds` to Module 2:

```javascript
const market = monitor.getMarket('condition_id');
const marketOdds = market.odds.up; // Use in edge calculation

const edge = yourPrediction - marketOdds;
```

## Next Steps

1. Run `node test_market_monitor.js` to verify setup
2. Run `node src/polymarket/market_monitor_cli.js` for live monitoring
3. Integrate with Module 2 for edge calculation
4. Set up alerts for high-edge opportunities
5. Build trading strategies based on market data

