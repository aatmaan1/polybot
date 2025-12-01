# Quick Start Guide - Frontend Dashboard

## Step 1: Install Dependencies

From the **root directory** (not frontend):

```bash
# Install root dependencies (if not already installed)
npm install

# Install frontend dependencies
cd frontend
npm install
cd ..
```

## Step 2: Start the Backend Server

From the **root directory**:

```bash
npm run server
```

This will start the API server on `http://localhost:3001`

## Step 3: Start the Frontend (in a new terminal)

From the **root directory**:

```bash
npm run frontend
```

Or if you're in the frontend directory:

```bash
cd frontend
npm start
```

This will start the React dev server on `http://localhost:3000`

## Step 4: Open in Browser

Open `http://localhost:3000` in your browser.

The frontend will automatically connect to the backend API.

## Troubleshooting

### "Missing script: server" error

You're in the wrong directory! Make sure you're in the **root directory** (`PolyMarket 2`), not the `frontend` directory.

Check your current directory:
```bash
pwd
```

You should see: `/Users/anujkumarkodam/Downloads/PolyMarket 2`

### Port already in use

If port 3001 is already in use, you can change it:
```bash
PORT=3002 npm run server
```

Then update the frontend to connect to port 3002 (or use environment variables).

### Frontend can't connect to backend

1. Make sure the backend server is running
2. Check that it's running on port 3001
3. Check browser console for connection errors

## Alternative: Production Build

If you want to serve everything from one server:

```bash
# Build the frontend
npm run frontend:build

# Start server (serves both API and frontend)
npm run server
```

Then open `http://localhost:3001` in your browser.


