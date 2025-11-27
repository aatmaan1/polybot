# Live Monitor Optimization Summary

## Changes Made

The live monitor has been optimized to separate static and dynamic data:

### Static Data (Loaded Once Per Market)
- Market ID
- Token IDs (UP/DOWN)
- Start/End times
- Price to Beat (Opening Price)
- Market slug, question, period
- Resolution source

**When Loaded:** Only when a new market is discovered (when current market expires)

### Dynamic Data (Updated Every 5 Seconds)
- Current Prices (Chainlink + Binance)
- Live Odds (UP/DOWN probabilities)
- Market Depth (Orderbooks)
- Best Bid/Ask
- Time Remaining
- Liquidity & Volume

**When Updated:** Every 5 seconds while market is live

## Performance Improvements

1. **Market Discovery**: Only runs when current market expires
2. **Opening Price Scraping**: Only done once per market (cached)
3. **Static Data Caching**: Market metadata cached until market expires
4. **Parallel Fetching**: Dynamic data fetched in parallel (odds, prices)

## Usage

```javascript
const LiveMarketMonitor = require('./src/polymarket/live_monitor');

const monitor = new LiveMarketMonitor(5000); // 5 second updates

monitor.onUpdate((data) => {
  // data contains both static and dynamic fields
  console.log('Market:', data.question);
  console.log('Opening Price:', data.openingPrice.openPrice); // Static
  console.log('Current Price:', data.chainlinkPrice.price); // Dynamic
  console.log('Odds UP:', data.odds.up); // Dynamic
});

monitor.start();
```

## File Structure

- `src/polymarket/live_monitor.js` - Core monitor class
- `live_market_monitor.js` - Standalone script with formatted display

