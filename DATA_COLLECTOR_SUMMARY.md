# Market Data Collector - Complete Summary

## ✅ What's Been Built

A comprehensive data collection system that captures **ALL** relevant market data from live BTC 15-minute markets for pattern analysis and strategy development.

## 🎯 Key Features

### 1. **Full Orderbook Capture (ALL Levels)**
- Captures **every single bid and ask** (not just top 5)
- Stores liquidity at each level
- Includes cumulative liquidity calculations
- Saves to both CSV (JSON string) and separate JSON files

### 2. **Auto Market Switching**
- Automatically switches to next live market when current one expires
- Tracks up to 3 markets simultaneously
- Seamlessly continues collection without interruption

### 3. **Core Metrics for Pattern Analysis**
The collector prominently tracks these key metrics (first columns in CSV):
- **`timeRemainingMinutes`** - How much time left in market
- **`oddsUp`** - Current market probability for UP
- **`priceVsStrikePercent`** - How far BTC is from strike (direction and magnitude)

These three metrics together determine:
- Consolidation patterns (when odds hit 70%, will they go to 100%?)
- Entry opportunities (optimal time + price + odds combinations)
- Reversal points (when "sure things" reverse)

### 4. **Comprehensive Data Collection**

Every 5 seconds, captures:
- **Time Data**: Remaining time, percentage, duration
- **Odds Data**: UP/DOWN probabilities, mid prices, best bid/ask with sizes
- **Spread Data**: Bid-ask spreads (absolute and percentage)
- **Orderbook Data**: 
  - Counts (total bids/asks)
  - Full liquidity (all levels, not just top 5)
  - Complete orderbook JSON (every level with price, size, value, cumulative liquidity)
- **Price Context**: BTC price, strike price, difference, percentage
- **Market Metadata**: Liquidity, volume, question, dates

## 📁 Data Storage Structure

```
logs/market_data/
└── 2025-12-01/
    ├── btc-updown-15m-1764603000.csv          # Main data (all snapshots)
    ├── btc-updown-15m-1764603000.jsonl        # JSON backup
    └── orderbooks/                             # Full orderbook snapshots
        ├── btc-updown-15m-1764603000_1733056800000.json
        ├── btc-updown-15m-1764603000_1733056805000.json
        └── ...
```

## 📊 CSV File Structure

**First 5 columns (most important for analysis):**
1. `timestamp` - Unix timestamp
2. `timestampISO` - ISO format timestamp
3. `timeRemainingMinutes` - ⭐ KEY METRIC
4. `oddsUp` - ⭐ KEY METRIC
5. `priceVsStrikePercent` - ⭐ KEY METRIC

**Full column list:**
- Core metrics (time, odds, price)
- Market identifiers
- Best bid/ask with sizes
- Spreads (absolute and percentage)
- Orderbook counts
- Full liquidity totals
- Price context
- Market metadata
- Full orderbook JSON (escaped)
- Final outcomes

## 🔍 Orderbook JSON Structure

Each orderbook JSON file contains:
```json
{
  "timestamp": 1733056800000,
  "timestampISO": "2025-12-01T10:00:00.000Z",
  "marketSlug": "btc-updown-15m-xxx",
  "timeRemainingMinutes": 12.5,
  "oddsUp": 0.70,
  "priceVsStrikePercent": 0.15,
  "up": {
    "bids": [
      {
        "price": 0.68,
        "size": 100.5,
        "value": 68.34,
        "cumulativeLiquidity": 68.34
      },
      // ... ALL bids
    ],
    "asks": [
      // ... ALL asks
    ],
    "timestamp": 1733056800000
  },
  "down": {
    // Same structure for DOWN token
  }
}
```

## 🚀 Usage

### Start Collection

```bash
# Option 1: Direct
node collect_market_data.js

# Option 2: Via npm
npm run collect:data
```

### What Happens

1. **Initialization**: Connects to CLOB and Binance APIs
2. **Market Discovery**: Finds all live BTC 15m markets
3. **Auto-Tracking**: Starts tracking earliest closing markets
4. **Continuous Collection**: Every 5 seconds:
   - Captures full orderbook (all levels)
   - Records time remaining, odds, price
   - Saves to CSV and JSON files
5. **Auto-Switching**: When market expires, automatically switches to next live market
6. **Final Outcomes**: Updates CSV with final results when markets settle

### Stop Collection

Press `Ctrl+C` - script will:
- Finish current collection cycle
- Display summary statistics
- Save all data gracefully

## 📈 Example Analysis Queries

### Find Consolidation Patterns

```python
import pandas as pd

# Load data
df = pd.read_csv('logs/market_data/2025-12-01/btc-updown-15m-xxx.csv')

# When odds hit 70% with >8 minutes remaining
at_70 = df[(df['oddsUp'] >= 0.70) & (df['timeRemainingMinutes'] > 8)]

# Check how many went to 100%
final_odds = df[df['timeRemainingMinutes'] < 1]['oddsUp']
went_to_100 = final_odds[final_odds >= 0.99]

# Success rate
success_rate = len(went_to_100) / len(at_70) * 100
print(f"70% → 100% success rate: {success_rate:.1f}%")
```

### Analyze by Time Remaining

```python
# Group by time remaining buckets
df['timeBucket'] = pd.cut(df['timeRemainingMinutes'], 
                          bins=[0, 5, 10, 15], 
                          labels=['0-5min', '5-10min', '10-15min'])

# Average odds movement in each bucket
odds_by_time = df.groupby('timeBucket')['oddsUp'].agg(['mean', 'std', 'min', 'max'])
```

### Analyze Price vs Odds Relationship

```python
# When BTC is 0.1% above strike, what should odds be?
above_strike = df[(df['priceVsStrikePercent'] >= 0.1) & 
                  (df['priceVsStrikePercent'] < 0.2)]

# Average odds when price is in this range
avg_odds = above_strike['oddsUp'].mean()
print(f"Avg odds when BTC is 0.1-0.2% above strike: {avg_odds*100:.1f}%")
```

### Full Orderbook Analysis

```python
import json
import glob

# Load all orderbook JSON files
orderbook_files = glob.glob('logs/market_data/2025-12-01/orderbooks/*.json')

for file in orderbook_files:
    with open(file) as f:
        data = json.load(f)
        
    # Analyze liquidity distribution
    up_bids = data['up']['bids']
    up_asks = data['up']['asks']
    
    # Find where 80% of liquidity is concentrated
    total_liquidity = up_bids[-1]['cumulativeLiquidity'] if up_bids else 0
    threshold = total_liquidity * 0.8
    
    # Find price level where 80% liquidity is
    for bid in up_bids:
        if bid['cumulativeLiquidity'] >= threshold:
            print(f"80% of bid liquidity at price: {bid['price']}")
            break
```

## 🎯 Key Insights to Look For

1. **Consolidation Thresholds**: At what odds level does consolidation become "irreversible"?
2. **Time-Based Patterns**: How do odds evolve in last 5 minutes vs first 10 minutes?
3. **Price-Adjusted Odds**: When BTC is X% above strike, what should odds be? (vs what they actually are)
4. **Liquidity Patterns**: How does orderbook depth change as market approaches expiry?
5. **Entry Sweet Spots**: Optimal combinations of time remaining + odds + price position

## 📝 Notes

- **Collection Interval**: 5 seconds (configurable via `COLLECTION_INTERVAL_MS`)
- **Max Markets**: Tracks up to 3 markets simultaneously
- **Auto-Switching**: Seamlessly switches when markets expire
- **Error Handling**: Continues even if individual requests fail
- **Data Format**: CSV for analysis, JSONL for backup, separate JSON for full orderbooks

## 🔄 Next Steps

1. **Run for 24-72 hours** to collect comprehensive data
2. **Analyze patterns** using Python/Excel
3. **Identify edges** (consolidation plays, reversal points, etc.)
4. **Backtest strategies** based on discovered patterns
5. **Implement trading logic** once edges are validated

---

**Ready to collect data!** Run `npm run collect:data` and let it run for a day or two to build your dataset.

