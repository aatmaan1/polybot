# Deployment Guide

This guide explains how to deploy the Polybot server to run continuously and the frontend to Vercel.

## 🖥️ Server Deployment (PM2)

### Prerequisites
- Node.js installed
- PM2 installed globally: `npm install -g pm2`

### Setup Steps

1. **Start the server with PM2:**
   ```bash
   npm run server:pm2
   ```

2. **Check server status:**
   ```bash
   npm run server:pm2:status
   ```

3. **View server logs:**
   ```bash
   npm run server:pm2:logs
   ```

4. **Setup PM2 to start on system boot:**
   ```bash
   pm2 startup
   # Follow the instructions it prints
   pm2 save
   ```

5. **Useful PM2 commands:**
   ```bash
   npm run server:pm2:restart    # Restart the server
   npm run server:pm2:stop        # Stop the server
   pm2 monit                      # Monitor server resources
   pm2 list                       # List all PM2 processes
   ```

### Server Configuration

The server configuration is in `ecosystem.config.js`. Key settings:
- **Port**: 3001 (configurable via `PORT` environment variable)
- **Auto-restart**: Enabled
- **Logs**: Stored in `./logs/` directory
- **Memory limit**: 1GB (auto-restarts if exceeded)

### Environment Variables

Create a `.env` file in the root directory:
```env
PORT=3001
NODE_ENV=production
# Add any other environment variables your bot needs
```

## 🌐 Frontend Deployment (Vercel)

### Prerequisites
- Vercel account (sign up at https://vercel.com)
- Vercel CLI installed: `npm install -g vercel`

### Setup Steps

1. **Navigate to frontend directory:**
   ```bash
   cd frontend
   ```

2. **Create environment file:**
   ```bash
   cp .env.example .env
   ```

3. **Update `.env` with your production server URL:**
   ```env
   REACT_APP_API_URL=https://your-server-domain.com
   REACT_APP_WS_URL=your-server-domain.com
   ```

4. **Deploy to Vercel:**

   **Option A: Using Vercel CLI**
   ```bash
   vercel login
   vercel --prod
   ```

   **Option B: Using GitHub Integration**
   - Push your code to GitHub
   - Go to https://vercel.com/new
   - Import your repository
   - Set root directory to `frontend`
   - Add environment variables in Vercel dashboard:
     - `REACT_APP_API_URL`: Your server URL
     - `REACT_APP_WS_URL`: Your WebSocket server URL
   - Deploy

5. **Configure Environment Variables in Vercel:**
   - Go to your project settings in Vercel
   - Navigate to "Environment Variables"
   - Add:
     - `REACT_APP_API_URL`: `https://your-server-domain.com`
     - `REACT_APP_WS_URL`: `your-server-domain.com` (or `wss://your-server-domain.com` for secure)

### Important Notes

- **CORS**: Make sure your server allows requests from your Vercel domain
- **WebSocket**: If using HTTPS, WebSocket must use WSS (secure WebSocket)
- **API URL**: Update `REACT_APP_API_URL` to point to your production server

## 🔧 Server Hosting Options

### Option 1: Local Machine (Current Setup)
- Server runs on your local machine
- Accessible via your public IP or domain
- Requires port forwarding if accessing from outside

### Option 2: VPS/Cloud Server
Recommended providers:
- **DigitalOcean**: https://www.digitalocean.com
- **AWS EC2**: https://aws.amazon.com/ec2
- **Linode**: https://www.linode.com
- **Hetzner**: https://www.hetzner.com

Steps:
1. Create a VPS instance
2. Install Node.js and PM2
3. Clone your repository
4. Install dependencies: `npm install`
5. Configure environment variables
6. Start with PM2: `npm run server:pm2`
7. Setup PM2 startup: `pm2 startup && pm2 save`

### Option 3: Railway/Render/Fly.io
Platform-as-a-Service options:
- **Railway**: https://railway.app
- **Render**: https://render.com
- **Fly.io**: https://fly.io

These platforms handle process management automatically.

## 🔒 Security Considerations

1. **Environment Variables**: Never commit `.env` files
2. **API Keys**: Store sensitive keys in environment variables
3. **CORS**: Configure CORS to only allow your Vercel domain
4. **HTTPS/WSS**: Use secure connections in production
5. **Firewall**: Restrict server access if possible

## 📊 Monitoring

### PM2 Monitoring
```bash
pm2 monit              # Real-time monitoring
pm2 logs polybot-server # View logs
pm2 status             # Check status
```

### Server Health Check
```bash
curl http://localhost:3001/api/status
```

## 🐛 Troubleshooting

### Server won't start
- Check logs: `npm run server:pm2:logs`
- Verify port is available: `lsof -i :3001`
- Check environment variables

### Frontend can't connect
- Verify `REACT_APP_API_URL` is correct
- Check CORS settings on server
- Verify WebSocket URL is correct
- Check browser console for errors

### PM2 not starting on boot
- Run `pm2 startup` again
- Follow the exact command it provides
- Run `pm2 save` after starting processes

## 📝 Quick Reference

```bash
# Server
npm run server:pm2          # Start server
npm run server:pm2:stop      # Stop server
npm run server:pm2:restart   # Restart server
npm run server:pm2:logs     # View logs

# Frontend (local)
cd frontend && npm start     # Development
cd frontend && npm run build # Production build

# Frontend (Vercel)
vercel --prod                # Deploy to production
```


