# 24+ Hour Data Collection Setup

## ✅ Current Status Check

### Verify Collector is Running

```bash
# Check PM2 status
pm2 list

# Should show:
# ┌────┬────────────────────┬──────────┬──────┬───────────┬──────────┬──────────┐
# │ id │ name               │ mode     │ ↺    │ status    │ cpu      │ memory   │
# ├────┼────────────────────┼──────────┼──────┼───────────┼──────────┼──────────┤
# │ 0  │ market-collector   │ fork     │ 0    │ online    │ X%       │ Xmb      │
# └────┴────────────────────┴──────────┴──────┴───────────┴──────────┴──────────┘
```

### Verify Data Collection

```bash
# Check latest data
ls -lh logs/market_data/$(date +%Y-%m-%d)/

# View latest CSV structure
head -1 logs/market_data/$(date +%Y-%m-%d)/*.csv | head -1

# Check if BTC price is being captured
tail -5 logs/market_data/$(date +%Y-%m-%d)/*.csv | grep -o "btcPrice,[^,]*" | head -5
```

---

## 🔋 Sleep Prevention Setup

### Option 1: PM2 + Caffeinate (Recommended for 24+ Hours)

**Best for:**
- Long-term collection (24+ hours)
- Background operation
- Automatic restart if crashes

**Start:**
```bash
npm run collect:24h:pm2
```

Or manually:
```bash
# Start collector with PM2
pm2 start collect_market_data.js --name "market-collector"
pm2 save

# Prevent sleep (in separate terminal or background)
caffeinate -d -i -m -s -u
```

**Stop:**
```bash
pm2 stop market-collector
# Then find and kill caffeinate: pkill caffeinate
```

### Option 2: Direct with Sleep Prevention

**Best for:**
- Simple setup
- Foreground operation
- Easy to monitor

**Start:**
```bash
npm run collect:24h
```

Or:
```bash
./start_collector_24h.sh
```

**Stop:** Press `Ctrl+C`

### Option 3: System Settings (Manual)

**macOS System Settings:**
1. System Settings → Battery → Options
2. Set "Prevent automatic sleeping on power adapter when display is off" to **ON**
3. Keep laptop **plugged in**

---

## ✅ Pre-Flight Checklist

Before starting 24+ hour collection, verify:

- [ ] **PM2 is running** (`pm2 list` shows `market-collector` as `online`)
- [ ] **New CSV structure** (50+ columns, not 31)
- [ ] **BTC price is captured** (check latest CSV row)
- [ ] **Sleep prevention active** (caffeinate running OR system settings configured)
- [ ] **Laptop plugged in** (if using system settings method)
- [ ] **Sufficient disk space** (check: `df -h`)
- [ ] **Network connection stable**

---

## 📊 Monitoring During Collection

### Check Status

```bash
# PM2 status
pm2 list

# Live logs
pm2 logs market-collector

# Monitor dashboard
pm2 monit
```

### Check Data Collection

```bash
# Count data points collected today
find logs/market_data/$(date +%Y-%m-%d) -name "*.csv" -exec wc -l {} + | tail -1

# Check latest snapshot
tail -1 logs/market_data/$(date +%Y-%m-%d)/*.csv | head -1

# Verify BTC price is being captured
grep -h "btcPrice" logs/market_data/$(date +%Y-%m-%d)/*.csv | grep -v "^btcPrice" | head -5
```

### Expected Collection Rate

- **5 seconds per snapshot**
- **12 snapshots per minute**
- **720 snapshots per hour**
- **17,280 snapshots per 24 hours**

For 10 markets simultaneously:
- **~172,800 data points per 24 hours**
- **~10-20 CSV files** (one per market)
- **~17,280 orderbook JSON files**

---

## 🔍 Data Quality Checks

### Every Few Hours, Verify:

1. **BTC Price Collection**
   ```bash
   # Should show BTC prices, not empty
   tail -10 logs/market_data/$(date +%Y-%m-%d)/*.csv | cut -d',' -f23 | grep -v "^$" | head -5
   ```

2. **Data Completeness**
   ```bash
   # Check for gaps (should be ~5 seconds between snapshots)
   node -e "
   const fs = require('fs');
   const csv = fs.readFileSync('logs/market_data/$(date +%Y-%m-%d)/btc-updown-15m-*.csv', 'utf8');
   const lines = csv.trim().split('\\n').slice(1);
   const timestamps = lines.map(l => parseInt(l.split(',')[0]));
   const gaps = timestamps.slice(1).map((t, i) => t - timestamps[i]);
   const largeGaps = gaps.filter(g => g > 10000);
   console.log('Large gaps (>10s):', largeGaps.length);
   "
   ```

3. **Orderbook Files**
   ```bash
   # Should be creating orderbook JSON files
   ls logs/market_data/$(date +%Y-%m-%d)/orderbooks/ | wc -l
   ```

---

## 🛑 Stopping Collection

### Graceful Stop

```bash
# Stop PM2 collector
pm2 stop market-collector

# Stop sleep prevention
pkill caffeinate

# Or if using direct method, just Ctrl+C
```

### Check Final Stats

```bash
# View collection summary
pm2 logs market-collector --lines 5 --nostream | grep "Collector"

# Count total data collected
find logs/market_data/$(date +%Y-%m-%d) -name "*.csv" -exec wc -l {} + | tail -1
```

---

## 📈 After 24 Hours - What to Expect

### Data Volume:
- **~17,000+ snapshots** per market
- **10-20 markets** tracked
- **~170,000+ total data points**
- **~17,000 orderbook JSON files**

### Analysis Ready:
- ✅ Sufficient for statistical analysis
- ✅ Can identify consolidation patterns
- ✅ Can backtest strategies
- ✅ Can find optimal entry points

---

## ⚠️ Troubleshooting

### Collector Stopped

```bash
# Check PM2 status
pm2 list

# Restart if needed
pm2 restart market-collector

# Check logs for errors
pm2 logs market-collector --lines 50
```

### Laptop Went to Sleep

```bash
# Check for data gaps
# If gaps found, restart collector and ensure sleep prevention is active
```

### Missing BTC Price

```bash
# Check logs
pm2 logs market-collector | grep -i "btc\|price\|binance"

# Restart if needed
pm2 restart market-collector
```

### Disk Space

```bash
# Check available space
df -h

# Each day's data is ~50-100MB
# 24 hours = ~100MB
# 7 days = ~700MB
```

---

## ✅ Ready for 24+ Hour Collection!

Your setup is configured for long-term data collection. The collector will:
- ✅ Run continuously in background (PM2)
- ✅ Prevent laptop from sleeping (caffeinate)
- ✅ Auto-switch to new markets
- ✅ Save all data to CSV and JSON
- ✅ Restart automatically if it crashes

**Just start it and let it run!**




