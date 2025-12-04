# PM2 Process Manager Guide

## ✅ Your Collector is Running!

PM2 has successfully started your market data collector as a background service.

## 📊 Useful PM2 Commands

### Monitor Status
```bash
# View all processes
pm2 list

# View detailed info
pm2 show market-collector

# Monitor in real-time
pm2 monit

# View logs
pm2 logs market-collector

# View last 100 lines of logs
pm2 logs market-collector --lines 100
```

### Control the Collector
```bash
# Stop the collector
pm2 stop market-collector

# Restart the collector
pm2 restart market-collector

# Delete from PM2 (stops and removes)
pm2 delete market-collector

# Reload (zero-downtime restart)
pm2 reload market-collector
```

### Auto-Start on Reboot

PM2 gave you this command - **run it** to auto-start on reboot:

```bash
sudo env PATH=$PATH:/opt/homebrew/Cellar/node/24.4.0/bin /Users/anujkumarkodam/.npm-global/lib/node_modules/pm2/bin/pm2 startup launchd -u anujkumarkodam --hp /Users/anujkumarkodam
```

**After running this**, PM2 will automatically restart your collector when your Mac reboots.

### View Logs

```bash
# Live logs (follow)
pm2 logs market-collector

# Last 50 lines
pm2 logs market-collector --lines 50

# Clear logs
pm2 flush market-collector
```

### Check Data Collection

```bash
# Check if data is being collected
ls -lh logs/market_data/$(date +%Y-%m-%d)/

# View latest CSV file
tail -f logs/market_data/$(date +%Y-%m-%d)/*.csv | head -20
```

## 🔍 Verify It's Working

1. **Check PM2 status:**
   ```bash
   pm2 list
   ```
   Should show `market-collector` as `online`

2. **Check logs:**
   ```bash
   pm2 logs market-collector --lines 20
   ```
   Should show collection activity

3. **Check data files:**
   ```bash
   ls -lh logs/market_data/$(date +%Y-%m-%d)/
   ```
   Should show CSV files being created/updated

## ⚠️ Important Notes

- **PM2 keeps running even if terminal closes** ✅
- **PM2 will restart if process crashes** ✅
- **PM2 will NOT prevent laptop sleep** ⚠️
  - If laptop sleeps, PM2 process also pauses
  - For 24/7 collection, use a server/VPS or prevent sleep

## 🛑 Stop Collection

```bash
pm2 stop market-collector
```

Or to completely remove:
```bash
pm2 delete market-collector
```

## 📈 Monitor Collection Stats

```bash
# Real-time monitoring dashboard
pm2 monit
```

This shows:
- CPU usage
- Memory usage
- Logs
- Process status




