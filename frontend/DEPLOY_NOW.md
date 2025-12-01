# Quick Deploy to Vercel

## Step 1: Login to Vercel
```bash
vercel login
```
This will open your browser to authenticate.

## Step 2: Deploy (First Time)
```bash
vercel
```
This will ask you some questions:
- Set up and deploy? **Yes**
- Which scope? **Your account**
- Link to existing project? **No** (first time)
- Project name? **polybot-ui** (or your choice)
- Directory? **./** (current directory)
- Override settings? **No**

## Step 3: Deploy to Production
```bash
vercel --prod
```

## Step 4: Set Environment Variables

After deployment, go to Vercel Dashboard:
1. Select your project
2. Go to Settings → Environment Variables
3. Add:
   - `REACT_APP_API_URL` = `http://localhost:3001` (or your server URL)
   - `REACT_APP_WS_URL` = `localhost:3001` (or your server domain)

4. Redeploy after adding variables

## Alternative: Deploy via GitHub

1. Push code to GitHub
2. Go to https://vercel.com/new
3. Import your repository
4. Set root directory to `frontend`
5. Add environment variables
6. Deploy


