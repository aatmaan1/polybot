# ✅ 24+ Hour Collection Setup Verification

## Current Status: **READY FOR 24+ HOUR COLLECTION** ✅

### ✅ Verification Results

**PM2 Status:**
- ✅ Collector running: `market-collector` (online)
- ✅ Uptime: Active and collecting
- ✅ Auto-restart: Enabled (PM2 default)

**Data Collection:**
- ✅ New CSV structure: **54 columns** (was 31)
- ✅ BTC price: **Captured** (84152.18 in latest snapshot)
- ✅ Orderbook data: **Full orderbooks** being saved
- ✅ Market switching: **Working** (auto-switching to new markets)

**Sleep Prevention:**
- ✅ Built-in: Collector has `caffeinate` integration
- ⚠️ **Action Needed**: Verify caffeinate is running (see below)

---

## 🔋 Sleep Prevention Setup

### Current Setup

The collector has **built-in sleep prevention** that runs `caffeinate` automatically. However, when running with PM2, you need to ensure sleep prevention is active separately.

### Option 1: Run Caffeinate Separately (Recommended)

**Start sleep prevention:**
```bash
# Run in background
caffeinate -d -i -m -s -u &

# Or run in separate terminal (keeps it visible)
caffeinate -d -i -m -s -u
```

**Check if running:**
```bash
ps aux | grep caffeinate | grep -v grep
```

**Stop:**
```bash
pkill caffeinate
```

### Option 2: Use the 24h Script

```bash
# This starts both PM2 collector AND caffeinate
npm run collect:24h:pm2
```

### Option 3: System Settings (Alternative)

1. **System Settings** → **Battery** → **Options**
2. Enable: **"Prevent automatic sleeping on power adapter when display is off"**
3. **Keep laptop plugged in**

---

## ✅ Pre-Flight Checklist

Before leaving it for 24+ hours:

- [x] **PM2 collector running** ✅ (verified: online)
- [x] **New CSV structure** ✅ (54 columns)
- [x] **BTC price captured** ✅ (84152.18)
- [ ] **Sleep prevention active** ⚠️ (verify with `ps aux | grep caffeinate`)
- [ ] **Laptop plugged in** (if using system settings)
- [ ] **Sufficient disk space** (check: `df -h`)
- [ ] **Network stable** (WiFi/Ethernet connected)

---

## 📊 Expected Collection After 24 Hours

### Data Volume:
- **Snapshots**: ~17,280 per market (every 5 seconds)
- **Markets**: 10-20 markets tracked
- **Total Data Points**: ~170,000+
- **Orderbook Files**: ~17,000 JSON files
- **Storage**: ~50-100 MB per day

### What You'll Have:
- ✅ Complete odds movement history
- ✅ Full orderbook evolution
- ✅ BTC price correlation
- ✅ Time-based patterns
- ✅ Market settlement outcomes

---

## 🔍 Monitoring Commands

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
# Count data points
find logs/market_data/$(date +%Y-%m-%d) -name "*.csv" -exec wc -l {} + | tail -1

# Check latest snapshot
tail -1 logs/market_data/$(date +%Y-%m-%d)/*.csv

# Verify BTC price
grep -h "btcPrice" logs/market_data/$(date +%Y-%m-%d)/*.csv | grep -v "^btcPrice" | head -5
```

### Check Sleep Prevention
```bash
# Verify caffeinate is running
ps aux | grep caffeinate | grep -v grep

# Should show: caffeinate -d -i -m -s -u
```

---

## 🛑 If Something Goes Wrong

### Collector Stopped
```bash
# Restart
pm2 restart market-collector

# Check logs
pm2 logs market-collector --lines 50
```

### Laptop Went to Sleep
```bash
# Check for data gaps
# Restart collector and ensure sleep prevention is active
```

### Missing Data
```bash
# Check PM2 logs for errors
pm2 logs market-collector --err --lines 100

# Verify network connection
ping -c 3 clob.polymarket.com
```

---

## 📈 After 24 Hours - Next Steps

1. **Verify Collection**
   ```bash
   # Count total data points
   find logs/market_data/$(date +%Y-%m-%d) -name "*.csv" -exec wc -l {} + | tail -1
   ```

2. **Check Data Quality**
   ```bash
   # Run data completeness check
   node -e "
   const fs = require('fs');
   const csv = fs.readFileSync('logs/market_data/$(date +%Y-%m-%d)/btc-updown-15m-*.csv', 'utf8');
   const lines = csv.trim().split('\\n');
   console.log('Total rows:', lines.length - 1);
   console.log('Expected (24h):', 24 * 60 * 12); // 17,280
   "
   ```

3. **Analyze Patterns**
   - Consolidation patterns (odds 70% → 100%)
   - Orderbook evolution
   - Time-based entry points
   - Optimal exit timing

---

## ✅ Final Setup Steps

### 1. Start Sleep Prevention (if not already running)

```bash
caffeinate -d -i -m -s -u &
```

### 2. Verify Everything is Running

```bash
# Check PM2
pm2 list

# Check sleep prevention
ps aux | grep caffeinate | grep -v grep

# Check data collection
ls -lh logs/market_data/$(date +%Y-%m-%d)/
```

### 3. Monitor for First 5 Minutes

```bash
# Watch logs
pm2 logs market-collector

# Check data is being written
watch -n 5 'ls -lh logs/market_data/$(date +%Y-%m-%d)/ | tail -5'
```

### 4. Leave It Running!

The collector will:
- ✅ Run continuously in background
- ✅ Auto-switch to new markets
- ✅ Save all data automatically
- ✅ Restart if it crashes (PM2)
- ✅ Prevent sleep (if caffeinate running)

---

## 🎯 You're All Set!

**Current Status:**
- ✅ Collector running with new code
- ✅ Data structure correct (54 columns)
- ✅ BTC price being captured
- ✅ Full orderbooks saved
- ⚠️ **Just need to start sleep prevention**

**To Start Sleep Prevention:**
```bash
caffeinate -d -i -m -s -u &
```

**Then verify:**
```bash
ps aux | grep caffeinate | grep -v grep
```

**Ready for 24+ hour collection!** 🚀




