# Polybot UI

A modern, modular dashboard for the Polybot trading system - a sophisticated bot for trading on Polymarket BTC Up/Down prediction markets.

## Features

- 🎨 **Modern UI**: Clean, black and white Notion-inspired design
- 📊 **Real-time Dashboard**: Live updates via WebSocket
- 🎯 **Modular Layout**: Drag-and-drop sections that you can rearrange
- 📱 **Responsive**: Works on all screen sizes
- 🔄 **Live Trading**: Support for both paper trading and live trading modes
- 📈 **Complete Visibility**: Portfolio, market info, trading signals, and recent trades all in one view

## Sections

1. **Control Panel**: Start/stop bot, select timeframe, enable trading
2. **Portfolio**: Wallet balance, P&L, token positions, exposure
3. **Market Info**: Current market, odds, BTC price, opening price
4. **Trading Signal**: Predictions, edge calculations, trade recommendations
5. **Recent Trades**: History of executed trades

## Tech Stack

- **Frontend**: React 18, react-grid-layout for drag-and-drop
- **Backend**: Node.js, Express, WebSocket
- **APIs**: Polymarket CLOB API, Binance API
- **Blockchain**: Ethers.js, Polygon network

## Setup

### Prerequisites

- Node.js 18+
- npm or yarn

### Installation

1. Clone the repository:
```bash
git clone https://github.com/YOUR_USERNAME/Polybot-UI.git
cd Polybot-UI
```

2. Install dependencies:
```bash
npm install
cd frontend && npm install && cd ..
```

3. Set up environment variables:
```bash
cp .env.example .env
# Edit .env with your configuration
```

4. Start the backend server:
```bash
npm run server
```

5. Start the frontend (in a new terminal):
```bash
npm run frontend
```

6. Open http://localhost:3000 in your browser

## Usage

1. **Start the Bot**: Click "Start Bot" in the Control Panel
2. **Select Timeframe**: Choose 15m, 1h, 4h, daily, or weekly
3. **Choose Mode**: Paper Trading (simulation) or Live Trading (real money)
4. **Monitor**: Watch real-time updates in all sections
5. **Customize**: Drag and resize sections to your preference

## Project Structure

```
Polybot-UI/
├── frontend/          # React frontend application
│   ├── src/
│   │   ├── components/  # React components
│   │   ├── App.js       # Main app component
│   │   └── ...
│   └── package.json
├── src/               # Backend source code
│   ├── bot/          # Trading bot logic
│   ├── polymarket/   # Polymarket API integration
│   └── ...
├── server.js          # Express server and WebSocket
└── package.json       # Root package.json
```

## Development

- Backend runs on: http://localhost:3001
- Frontend runs on: http://localhost:3000
- WebSocket connects to: ws://localhost:3001

## License

MIT

## Contributing

Contributions welcome! Please open an issue or submit a pull request.


