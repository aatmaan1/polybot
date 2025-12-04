# How to Run the Bot

## Prerequisites

1. **Node.js installed** (v14 or higher)
2. **Private Key configured** (for full functionality)

## Setup Steps

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Private Key

**Option A: Create `.env` file** (Recommended)
```bash
# In project root
echo "PRIVATE_KEY=your_polygon_private_key_here" > .env
```

**Option B: Edit `config/secrets.env`**
```bash
# Edit config/secrets.env
PRIVATE_KEY=your_polygon_private_key_here
```

**Private Key Format:**
- Polygon (chainId: 137) wallet private key
- Format: `0x` + 64 hex characters
- Example: `0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef`

### 3. Verify Configuration
```bash
node -e "const {getSecret} = require('./src/utils/config'); console.log(getSecret('privateKey') ? '✅ Key loaded' : '❌ Key not found')"
```

## Running the Bot

### Option 1: Test Run Bot (Recommended - Interactive)
```bash
node test_run_bot.js
```

**Features:**
- Interactive market selection
- Shows recommendations with performance tracking
- Displays fair value analysis
- Shows P&L for each recommendation
- Updates every 5 seconds

**What you'll see:**
- Market selection prompt (15m, 1h, 4h, daily)
- Real-time analysis with fair value odds
- Existing positions with P&L tracking
- New recommendations
- Performance summary

### Option 2: Main Bot (Direct)
```bash
node src/index.js
```

**Features:**
- Automatically finds current BTC-15m market
- Runs continuously
- Uses logger module for output

### Option 3: Module Tests

**Test Module 2 (Analysis):**
```bash
node test_module2.js
```

**Test Module 3 (Polymarket):**
```bash
node test_module3.js
```

**Test Market Discovery:**
```bash
npm run test:discovery
```

## What to Expect

### Initial Output
```
═══════════════════════════════════════════════════════════════════════
  TEST RUN BOT - Automated Trading
═══════════════════════════════════════════════════════════════════════

Select timeframe:
1. 15m (15-minute markets)
2. 1h (Hourly markets)
3. 4h (4-hour markets)
4. Daily markets
Enter choice (1-4): 
```

### After Selection
```
╔═══════════════════════════════════════════════════════════════════════╗
║                    🤖 TEST RUN BOT                    ║
╠═══════════════════════════════════════════════════════════════════════╣
║  Market: Bitcoin Up or Down - November 28, 5:15AM-5:30AM ET (15m)  ║
║  Price: $91,607.25  │  Strike: $91,517.36  │  Diff: +$89.89  ║
║  Time Remaining: 0h 6m 22s  ║
║  Model: 66.6% UP  │  Market: 82.5% UP  │  Edge: 15.9%  ║
║  Positions: UP 0/3  │  DOWN 0/3  ║
╠═══════════════════════════════════════════════════════════════════════╣
║  🔴 ACTION: NO_TRADE  ║
╚═══════════════════════════════════════════════════════════════════════╝

═══════════════════════════════════════════════════════════════════════
  RECOMMENDATIONS & PERFORMANCE TRACKING
═══════════════════════════════════════════════════════════════════════

📊 EXISTING POSITIONS (1):
  1. 📈 Position #1 (UP): Entry 60.0% → Current 75.0% (+25.0%) | P&L: 🟢 +$0.250 (+25.0%) | Held: 5m 0s
     Action: HOLD - Holding UP position: Edge 8.5% (held for 300s)

💰 PERFORMANCE TRACKING (3 total, 1 exited):
   Active P&L: 🟢 $0.315 (+15.8% avg)
   Exited P&L: 🟢 $0.450 (+15.0% avg)
   Win Rate: 100.0% (2W / 0L)
   Total P&L: 🟢 $0.765

📊 FAIR VALUE ANALYSIS:
   Fair Value: 92.0% UP vs Market: 82.5% UP
   Fair Value: 92.0% UP (Price +0.098% from strike, 1.5 min remaining, expected movement: 0.15%)
   ✅ Market undervalues UP: Fair value 92.0% vs Market 82.5% (mispricing: +9.5%)

Market URL: https://polymarket.com/event/btc-updown-15m-1764324900

Last Updated: 2025-11-28T10:44:09.945Z | Updates every 5 seconds
Bot Status: RUNNING
Press Ctrl+C to stop
```

## Stopping the Bot

Press `Ctrl+C` to stop gracefully. The bot will:
- Close WebSocket connections
- Save any pending data
- Exit cleanly

## Troubleshooting

### Issue: "PRIVATE_KEY not found"
**Solution**: Make sure `.env` or `config/secrets.env` contains your private key

### Issue: "No markets found"
**Solution**: 
- Check internet connection
- Verify Polymarket API is accessible
- Try different timeframe

### Issue: "CLOB initialization failed"
**Solution**:
- Verify private key format (0x + 64 hex chars)
- Ensure private key is valid Polygon wallet key
- Check that `@polymarket/clob-client` is installed

### Issue: "Empty orderbook"
**Solution**: This is normal for one-sided markets. The bot now handles this correctly.

## Configuration

Edit `config/default.json` to adjust:
- `minEdge`: Minimum edge threshold (default: 0.05 = 5%)
- `minHoldTimeSeconds`: Minimum hold time (default: 60 seconds)
- `betSize`: Bet size per trade (default: $1)
- `maxPositionsPerMarket`: Max positions (default: 3)

## Next Steps

1. Run the bot and observe recommendations
2. Check performance tracking for each recommendation
3. Monitor fair value analysis
4. Adjust thresholds in `config/default.json` if needed







