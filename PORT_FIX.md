# Port 3001 Already in Use - Solution

## Problem
Port 3001 is already in use by another process.

## Solution Applied
The server is now running on **port 3002** instead.

## Current Setup

✅ **Backend Server**: Running on `http://localhost:3002`
✅ **Frontend**: Updated to connect to port 3002

## To Use

### Option 1: Use Port 3002 (Current Setup)
The server is already running on port 3002. Just start the frontend:

```bash
npm run frontend
```

Then open `http://localhost:3000` in your browser.

### Option 2: Free Port 3001 and Use It
If you want to use port 3001, kill the process using it:

```bash
# Find and kill process on port 3001
lsof -ti:3001 | xargs kill -9

# Then start server on port 3001
npm run server
```

Then update the frontend back to port 3001:
- `frontend/src/App.js`: Change `localhost:3002` to `localhost:3001`
- `frontend/src/components/ControlPanel.js`: Change `localhost:3002` to `localhost:3001`

### Option 3: Use Environment Variable
You can set a custom port:

```bash
PORT=3003 npm run server
```

Then update frontend to use port 3003.

## Quick Start (Current Setup)

1. **Backend is already running** on port 3002 ✅
2. **Start frontend**:
   ```bash
   npm run frontend
   ```
3. **Open browser**: `http://localhost:3000`

The frontend will automatically connect to the backend on port 3002.


