# Sleep Prevention Guide

## ⚠️ Important: Laptop Sleep Stops Collection

When your laptop goes to sleep, **all processes pause**, including the data collector. This means you'll miss data during sleep periods.

## ✅ Solutions

### Option 1: Prevent Sleep While Running (Recommended for Mac)

**Use the provided script:**
```bash
npm run collect:data:no-sleep
```

Or directly:
```bash
./run_collector_no_sleep.sh
```

This uses macOS's `caffeinate` command to prevent sleep while the collector runs.

**Manual method:**
```bash
# In a separate terminal, run:
caffeinate -d -i -m -s -u

# Then in another terminal:
npm run collect:data
```

### Option 2: Disable Sleep Prevention (If You Want to Allow Sleep)

If you want to allow sleep (and accept gaps in data):
```bash
PREVENT_SLEEP=false npm run collect:data
```

### Option 3: Run on a Server/VPS (Best for Long-Term)

For continuous 24/7 collection:
- Deploy to a cloud server (AWS, DigitalOcean, etc.)
- Use a VPS that stays on
- Run as a background service with `pm2` or `systemd`

**Example with PM2:**
```bash
npm install -g pm2
pm2 start collect_market_data.js --name "market-collector"
pm2 save
pm2 startup  # Auto-start on reboot
```

### Option 4: Keep Laptop Awake Manually

**macOS System Settings:**
1. System Settings → Battery → Options
2. Set "Prevent automatic sleeping on power adapter when display is off" to ON
3. Keep laptop plugged in

**Or use:**
```bash
# Prevent sleep (run in separate terminal)
caffeinate -d -i -m -s -u
```

## 📊 Handling Data Gaps

The collector will automatically:
- Resume collection when your laptop wakes up
- Switch to new markets if old ones expired during sleep
- Continue tracking markets that are still live

However, you'll have **gaps** in the data during sleep periods. This is usually fine for pattern analysis, but be aware when analyzing time-series data.

## 🔍 Checking for Gaps

After collection, you can check for gaps:
```python
import pandas as pd

df = pd.read_csv('logs/market_data/2025-12-01/btc-updown-15m-xxx.csv')
df['timestamp'] = pd.to_datetime(df['timestampISO'])

# Calculate time differences between snapshots
df['timeDiff'] = df['timestamp'].diff().dt.total_seconds()

# Find gaps > 10 seconds (normal is 5 seconds)
gaps = df[df['timeDiff'] > 10]
print(f"Found {len(gaps)} gaps in data")
print(gaps[['timestamp', 'timeDiff']])
```

## 💡 Recommendations

**For short runs (few hours):**
- Use `npm run collect:data:no-sleep` to prevent sleep

**For long runs (24+ hours):**
- Deploy to a cloud server/VPS
- Or use a dedicated machine that stays on
- Consider using PM2 for process management

**For testing/development:**
- Allow sleep (gaps are OK for testing)
- Focus on active periods when laptop is awake




