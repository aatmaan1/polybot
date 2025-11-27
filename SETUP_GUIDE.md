# Quick Setup Guide

## 1. Environment Configuration

Create a `.env` file in the project root:

```env
PRIVATE_KEY=your_polygon_private_key_here
```

**Note**: The `.env` file is gitignored. You can also use `config/secrets.env` if preferred.

## 2. Test Market Monitor

Run the test script to verify everything works:

```bash
npm run test:monitor
# or
node test_market_monitor.js
```

## 3. Run Live Monitor

Start the continuous market monitor:

```bash
npm run monitor
# or
node src/polymarket/market_monitor_cli.js
```

This will:
- Discover all BTC markets
- Update every 30 seconds
- Display live market data including:
  - Market ID, question, period
  - Strike price (price to beat)
  - Token IDs (UP and DOWN)
  - Live odds
  - Orderbook data
  - Time remaining

## 4. Use in Your Code

```javascript
const { BTCMarketMonitor } = require('./src/polymarket/market_monitor');

const monitor = new BTCMarketMonitor();

monitor.onUpdate((markets) => {
  markets.forEach(m => {
    console.log(`${m.question}`);
    console.log(`  Strike: $${m.strikePrice}`);
    console.log(`  Odds UP: ${(m.odds.up * 100).toFixed(2)}%`);
    console.log(`  Time: ${m.timeRemaining.formatted}`);
  });
});

await monitor.start(30000); // Update every 30s
```

## What You Get

Each market includes:

✅ **Market ID** - Condition ID for trading  
✅ **Start/End Time** - Market timing  
✅ **Period** - Duration (1m, 5m, 15m, 1h, etc.)  
✅ **Time Remaining** - Countdown to market end  
✅ **Strike Price** - Price to beat  
✅ **Token IDs** - UP token (0) and DOWN token (1)  
✅ **Live Odds** - Current probabilities  
✅ **Orderbook** - Full bid/ask data  
✅ **Best Bid/Ask** - Current best prices  

## Files Created

- `src/polymarket/market_monitor.js` - Core monitoring system
- `src/polymarket/market_monitor_cli.js` - CLI tool
- `test_market_monitor.js` - Test script
- `MARKET_MONITOR_README.md` - Full documentation
- `.env` - Environment file (create this yourself)

## Next Steps

1. ✅ Set up `.env` with your private key
2. ✅ Run `npm run test:monitor` to verify
3. ✅ Run `npm run monitor` for live monitoring
4. ✅ Integrate with Module 2 for trading

