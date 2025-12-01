# Market Data Collector

## Overview

The `collect_market_data.js` script continuously monitors all live BTC 15-minute markets and collects comprehensive data every 5 seconds for pattern analysis and strategy development.

## What Data is Collected

For each market, every 5 seconds, the collector captures:

### Time Data
- `timeRemainingMs` - Milliseconds until market expires
- `timeRemainingPercent` - Percentage of market duration remaining
- `timeRemainingMinutes` - Minutes remaining
- `marketDurationMs` - Total market duration

### Odds Data
- `oddsUp` / `oddsDown` - Current market probabilities
- `bestBidUp` / `bestAskUp` - Best bid/ask for UP token
- `bestBidDown` / `bestAskDown` - Best bid/ask for DOWN token
- `spreadUp` / `spreadDown` - Bid-ask spreads

### Orderbook Depth
- `upBidDepth` / `upAskDepth` / `upTotalDepth` - Liquidity on UP side
- `downBidDepth` / `downAskDepth` / `downTotalDepth` - Liquidity on DOWN side

### BTC Price Context
- `btcPrice` - Current BTC price from Binance
- `strikePrice` - Opening/strike price for the market
- `priceVsStrike` - Dollar difference (BTC - Strike)
- `priceVsStrikePercent` - Percentage difference

### Market Metadata
- `marketLiquidity` - Total market liquidity
- `marketVolume` - Total market volume
- `finalResult` - Final outcome (UP/DOWN) - filled after settlement

## Usage

### Start Collection

```bash
node collect_market_data.js
```

The script will:
1. Initialize CLOB and Binance connections
2. Discover all live BTC 15m markets
3. Start collecting data every 5 seconds
4. Save data to `logs/market_data/{YYYY-MM-DD}/` directory

### Stop Collection

Press `Ctrl+C` to gracefully stop. The script will:
- Finish current collection cycle
- Display summary statistics
- Save all data

## Data Storage

### Directory Structure

```
logs/market_data/
└── 2025-12-01/
    ├── btc-updown-15m-1764603000.csv
    ├── btc-updown-15m-1764603000.jsonl
    ├── btc-updown-15m-1764603600.csv
    └── btc-updown-15m-1764603600.jsonl
```

### File Formats

**CSV Files** (`{marketSlug}.csv`):
- One file per market
- Headers in first row
- One row per 5-second snapshot
- Easy to import into Excel/Python for analysis

**JSONL Files** (`{marketSlug}.jsonl`):
- One file per market
- One JSON object per line (JSON Lines format)
- Complete data backup
- Easy to parse programmatically

## Example Analysis

After collecting data, you can analyze patterns like:

### Consolidation Play Analysis

```python
import pandas as pd

# Load data
df = pd.read_csv('logs/market_data/2025-12-01/btc-updown-15m-xxx.csv')

# Find when odds hit 70%
at_70 = df[df['oddsUp'] >= 0.70]

# Check how many went to 100%
went_to_100 = df[df['oddsUp'] >= 0.99]

# Calculate success rate
success_rate = len(went_to_100) / len(at_70) * 100
```

### Time-Based Patterns

```python
# Analyze odds movement in last 5 minutes
last_5min = df[df['timeRemainingMinutes'] <= 5]

# Check consolidation patterns
consolidation = last_5min[last_5min['oddsUp'] >= 0.80]
```

## Requirements

- Node.js installed
- PRIVATE_KEY configured (for CLOB access - optional, some features may be limited without it)
- Internet connection for:
  - Polymarket API access
  - Binance API access

## Notes

- The script runs continuously until stopped
- Data is appended to files in real-time
- Each market gets its own CSV/JSONL file
- Final outcomes are updated when markets settle
- Errors are logged but don't stop collection

## Next Steps

1. **Run for 24-72 hours** to collect data across different market conditions
2. **Analyze patterns** using Python/Excel to find edges
3. **Backtest strategies** based on discovered patterns
4. **Implement trading logic** once edges are validated

## Troubleshooting

### "CLOB initialization failed"
- This is OK if you don't have PRIVATE_KEY set
- Some orderbook data may be limited
- Odds data will still be collected via web scraping

### "No markets found"
- Check internet connection
- Verify Polymarket API is accessible
- Markets may have expired - wait for new ones

### "Missing token IDs"
- Some markets may not have token IDs immediately
- Script will skip these and retry on next cycle

