# Vercel Frontend Deployment Guide

## 🚀 Quick Deploy to Vercel

### Option 1: Vercel CLI (Recommended)

```bash
# 1. Install Vercel CLI (if not already installed)
npm install -g vercel

# 2. Navigate to frontend directory
cd frontend

# 3. Login to Vercel
vercel login

# 4. Deploy (first time - will ask questions)
vercel

# 5. Deploy to production
vercel --prod
```

### Option 2: GitHub Integration

1. **Push your code to GitHub**
   ```bash
   git add .
   git commit -m "Ready for Vercel deployment"
   git push origin main
   ```

2. **Import to Vercel**
   - Go to https://vercel.com/new
   - Click "Import Git Repository"
   - Select your repository
   - Configure:
     - **Root Directory**: `frontend`
     - **Framework Preset**: Create React App
     - **Build Command**: `npm run build`
     - **Output Directory**: `build`

3. **Add Environment Variables**
   - Go to Project Settings → Environment Variables
   - Add:
     ```
     REACT_APP_API_URL = https://your-server-domain.com
     REACT_APP_WS_URL = your-server-domain.com
     ```
   - For secure WebSocket (HTTPS), use:
     ```
     REACT_APP_WS_URL = wss://your-server-domain.com
     ```

4. **Redeploy**
   - After adding environment variables, click "Redeploy"

## 🔧 Configuration

### Environment Variables

In Vercel Dashboard → Settings → Environment Variables:

| Variable | Description | Example |
|----------|-------------|---------|
| `REACT_APP_API_URL` | Your backend server URL | `https://api.yourdomain.com` |
| `REACT_APP_WS_URL` | WebSocket server URL | `api.yourdomain.com` or `wss://api.yourdomain.com` |

### Custom Domain

1. Go to Project Settings → Domains
2. Add your custom domain
3. Follow DNS configuration instructions

## 📝 Important Notes

- **CORS**: Make sure your server allows requests from your Vercel domain
- **WebSocket**: If using HTTPS, WebSocket must use WSS protocol
- **Environment Variables**: Must start with `REACT_APP_` to be accessible in React
- **Build**: Vercel automatically runs `npm run build` in the `frontend` directory

## 🔄 Updating Deployment

After making changes:

```bash
# Using CLI
cd frontend
vercel --prod

# Or push to GitHub (if using GitHub integration)
git push origin main
```

## 🐛 Troubleshooting

### Build Fails
- Check build logs in Vercel dashboard
- Ensure all dependencies are in `package.json`
- Verify Node.js version compatibility

### Can't Connect to Server
- Verify `REACT_APP_API_URL` is correct
- Check CORS settings on server
- Verify server is running and accessible

### WebSocket Connection Fails
- Ensure `REACT_APP_WS_URL` is correct
- For HTTPS sites, use `wss://` protocol
- Check server WebSocket configuration


