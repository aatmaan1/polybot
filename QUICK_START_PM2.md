# Quick Start: PM2 Server Setup

## 🚀 Start Server with PM2 (One-time setup)

```bash
# 1. Start the server
npm run server:pm2

# 2. Setup PM2 to start on system boot
pm2 startup
# Follow the command it prints (usually something like:
# sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u yourusername --hp /home/yourusername)

# 3. Save the current PM2 process list
pm2 save
```

## ✅ Verify It's Running

```bash
# Check status
npm run server:pm2:status

# View logs
npm run server:pm2:logs

# Test API
curl http://localhost:3001/api/status
```

## 📋 Common Commands

```bash
npm run server:pm2          # Start server
npm run server:pm2:stop     # Stop server
npm run server:pm2:restart  # Restart server
npm run server:pm2:logs     # View logs
npm run server:pm2:status   # Check status
```

## 🔄 After System Restart

PM2 will automatically start the server. No manual commands needed!

## 🐛 Troubleshooting

If server doesn't start on boot:
```bash
pm2 startup    # Run again and follow instructions
pm2 save       # Save current processes
```


