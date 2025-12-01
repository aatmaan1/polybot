# Polybot Frontend Dashboard

A sleek, modern web dashboard for monitoring and controlling the Polybot trading system.

## Features

✨ **Modern Design**
- Beautiful gradient backgrounds with subtle animations
- Glassmorphism effects with backdrop blur
- Smooth transitions and hover effects
- Responsive grid layout

📊 **Comprehensive Information Display**
- **Portfolio Section**: Total value, P&L, USDC balance, exposure levels
- **Market Info**: Current market, BTC price, opening price, odds (UP/DOWN)
- **Trading Signals**: Model predictions vs market odds, edge calculations, buy/sell signals
- **Recent Trades**: Complete trade history with details (size, price, value, order IDs)

🎮 **Control Panel**
- Start/Stop bot functionality
- Timeframe selection (15m, 1h, 4h, daily, weekly, monthly)
- Paper trading vs Live trading toggle
- Real-time status indicators

🔄 **Real-time Updates**
- WebSocket connection for instant updates
- Automatic fallback to polling if WebSocket unavailable
- Updates every 5 seconds

## Getting Started

### Prerequisites

- Node.js 16+ installed
- All bot dependencies installed (`npm install` in root directory)

### Installation

1. Install frontend dependencies:
```bash
cd frontend
npm install
cd ..
```

2. Install backend server dependencies (if not already installed):
```bash
npm install express cors
```

### Running the Frontend

#### Development Mode

1. Start the backend server:
```bash
npm run server
```

2. In a new terminal, start the frontend development server:
```bash
npm run frontend
```

3. Open your browser to `http://localhost:3000`

The frontend will automatically connect to the backend API at `http://localhost:3001`

#### Production Mode

1. Build the frontend:
```bash
npm run frontend:build
```

2. Start the server (serves both API and frontend):
```bash
npm run server
```

3. Open your browser to `http://localhost:3001`

## Usage

### Starting the Bot

1. Select a **timeframe** from the dropdown (15m, 1h, 4h, daily, weekly, monthly)
2. Optionally enable **Live Trading** (⚠️ uses real money - be careful!)
3. Click **🚀 Start Bot**

The bot will:
- Initialize Binance connections
- Find the active market for your selected timeframe
- Start monitoring and analyzing in real-time

### Monitoring

Once started, the dashboard displays:

- **Portfolio**: Your current balance, P&L, and exposure
- **Market**: Current market details, BTC price, odds
- **Signals**: Trading recommendations based on model predictions
- **Trades**: All executed trades with full details

### Stopping the Bot

Click **⏹️ Stop Bot** to gracefully shut down the bot and close all connections.

## Design Highlights

### Color Scheme
- **Primary**: Blue gradient (#4a9eff → #7b68ee)
- **Success**: Green (#4ade80)
- **Danger**: Red (#f87171)
- **Warning**: Yellow (#fbbf24)
- **Background**: Dark navy (#0a0e27)

### Visual Effects
- Glassmorphism cards with backdrop blur
- Gradient text effects
- Smooth hover animations
- Pulsing indicators for active states
- Custom scrollbars

### Typography
- Clean, modern sans-serif fonts
- Optimized letter spacing
- Clear hierarchy with font weights
- Responsive sizing

## Architecture

### Frontend Structure
```
frontend/
├── public/
│   └── index.html
├── src/
│   ├── components/
│   │   ├── ControlPanel.js      # Bot controls
│   │   ├── Portfolio.js         # Portfolio display
│   │   ├── MarketInfo.js        # Market data
│   │   ├── TradingSignal.js     # Signals & predictions
│   │   └── RecentTrades.js      # Trade history
│   ├── App.js                   # Main app component
│   ├── App.css                  # Main styles
│   └── index.js                 # Entry point
└── package.json
```

### Backend API

The server (`server.js`) provides:
- REST API endpoints (`/api/status`, `/api/start`, `/api/stop`)
- WebSocket server for real-time updates
- Serves built frontend in production

## Customization

### Changing Colors

Edit the CSS variables in component files:
- `App.css` - Main theme colors
- Component-specific CSS files for section colors

### Adjusting Update Frequency

In `server.js`, modify the interval:
```javascript
botState.updateInterval = setInterval(tradingLoop, 5000); // 5 seconds
```

### Adding New Components

1. Create component in `frontend/src/components/`
2. Import and add to `App.js`
3. Add to grid layout in `App.css`

## Troubleshooting

### WebSocket Connection Issues

If you see "Disconnected" status:
- Check that the server is running on port 3001
- The frontend will automatically fall back to polling
- Check browser console for errors

### No Data Displayed

- Ensure the bot is started via the Control Panel
- Check browser console for API errors
- Verify backend server is running

### Build Errors

- Clear `node_modules` and reinstall: `rm -rf node_modules && npm install`
- Check Node.js version: `node --version` (should be 16+)

## Performance

- Optimized re-renders with React hooks
- Efficient WebSocket message handling
- Lazy loading for trade history
- Smooth 60fps animations

## Browser Support

- Chrome/Edge (latest)
- Firefox (latest)
- Safari (latest)
- Mobile browsers (responsive design)

---

**Enjoy your sleek trading dashboard! 🚀**


