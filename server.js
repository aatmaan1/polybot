#!/usr/bin/env node
/**
 * Backend API Server for Polybot Frontend
 * 
 * Exposes bot data via REST API and WebSocket for real-time updates
 */

const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

// Import bot modules
const binanceWS = require('./src/data/binance_ws');
const binanceREST = require('./src/data/binance_rest');
const state = require('./src/data/state');
const { predict } = require('./src/model/prediction');
// Use POLYBOT-MIND FINAL strategy
const { processSignal, processEdge, getModelInfo } = require('./src/bot/strategy_mind');
const { findMarketsByTimeframe, getMarketData } = require('./src/polymarket/market_monitor');
const { getLiveOddsFromTokenIds } = require('./src/polymarket/odds');
const { scrapePriceToBeat } = require('./src/polymarket/web_scraper');
const { getMarketBySlug } = require('./src/polymarket/gamma');
const polybotTrader = require('./src/bot/polybot-trader');
const { ethers } = require('ethers');

// Log model info
const modelInfo = getModelInfo();
console.log(`[Server] Loaded ${modelInfo.name} v${modelInfo.version}`);

// Import shared bot core logic (ensures changes to npm run live automatically reflect here)
const { 
  tradingLoop: coreTradingLoop, 
  initializeBot: coreInitializeBot,
  isMarketExpired: coreIsMarketExpired,
  switchToNextMarket: coreSwitchToNextMarket
} = require('./src/bot/live-bot-core');

const USDC_E_CONTRACT = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174';
const ERC20_ABI = ['function balanceOf(address) view returns (uint256)'];

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// CORS configuration - allow Vercel and localhost in production
const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);
    
    // In development, allow all origins
    if (process.env.NODE_ENV !== 'production') {
      return callback(null, true);
    }
    
    // In production, allow specific origins
    const allowedOrigins = [
      /^https:\/\/.*\.vercel\.app$/,
      process.env.FRONTEND_URL,
      'http://localhost:3000',
      'http://localhost:3001'
    ].filter(Boolean);
    
    const isAllowed = allowedOrigins.some(allowed => {
      if (typeof allowed === 'string') {
        return origin === allowed;
      }
      return allowed.test(origin);
    });
    
    if (isAllowed) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true
};

app.use(cors(corsOptions));
app.use(express.json());

// Serve static files from frontend build (only if it exists)
const buildPath = path.join(__dirname, 'frontend/build');
if (fs.existsSync(buildPath)) {
  app.use(express.static(buildPath));
  console.log('✓ Serving frontend build files');
} else {
  console.log('⚠ Frontend build not found - API only mode (use npm run frontend for dev server)');
}

// Bot state
let botState = {
  isRunning: false,
  currentMarket: null,
  selectedTimeframe: null,
  tradingEnabled: false,
  lastUpdate: null,
  updateInterval: null,
  recentTrades: [],
  sessionStartTime: null,
  startingPortfolioValue: null,
  startingUSDCBalance: null,
  startingTokenValue: null
};

// WebSocket clients
const clients = new Set();

function broadcast(data) {
  const message = JSON.stringify(data);
  clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

// WebSocket connection handler
wss.on('connection', (ws) => {
  clients.add(ws);
  console.log('Client connected. Total clients:', clients.size);
  
  // Send current state immediately (use clean state to avoid circular references)
  const cleanState = {
    isRunning: botState.isRunning,
    currentMarket: botState.currentMarket,
    selectedTimeframe: botState.selectedTimeframe,
    tradingEnabled: botState.tradingEnabled,
    lastUpdate: botState.lastUpdate,
    recentTrades: botState.recentTrades ? [...botState.recentTrades] : [],
    sessionStartTime: botState.sessionStartTime,
    startingPortfolioValue: botState.startingPortfolioValue,
    startingUSDCBalance: botState.startingUSDCBalance,
    startingTokenValue: botState.startingTokenValue,
    walletStatus: botState.walletStatus,
    currentPrice: botState.currentPrice,
    prediction: botState.currentPrediction,
    signal: botState.currentSignal,
    edge: botState.currentEdge
  };
  ws.send(JSON.stringify({ type: 'state', data: cleanState }));
  
  ws.on('close', () => {
    clients.delete(ws);
    console.log('Client disconnected. Total clients:', clients.size);
  });
});

/**
 * Get wallet status
 */
async function getWalletStatus() {
  try {
    if (!polybotTrader.wallet || !polybotTrader.provider) return null;
    
    const usdcContract = new ethers.Contract(USDC_E_CONTRACT, ERC20_ABI, polybotTrader.provider);
    const usdcBalance = await usdcContract.balanceOf(polybotTrader.wallet.address);
    const currentUSDCBalance = parseFloat(ethers.formatUnits(usdcBalance, 6));
    
    let currentTokenBalances = { UP: 0, DOWN: 0 };
    let currentTokenValues = { UP: 0, DOWN: 0 };
    
    if (botState.currentMarket?.upTokenId && botState.currentMarket?.downTokenId) {
      try {
        const balances = await polybotTrader.getBalances();
        currentTokenBalances = balances;
        
        const upOdds = botState.currentMarket?.oddsUp ?? 0.5;
        const downOdds = botState.currentMarket?.oddsDown ?? 0.5;
        
        const upBid = botState.currentMarket?.bestBidAskUp?.bid ?? upOdds;
        const downBid = botState.currentMarket?.bestBidAskDown?.bid ?? downOdds;
        
        currentTokenValues = {
          UP: balances.UP * upBid,
          DOWN: balances.DOWN * downBid
        };
      } catch (e) {
        // Silently fail
      }
    }
    
    const totalTokenValue = currentTokenValues.UP + currentTokenValues.DOWN;
    const totalPortfolioValue = currentUSDCBalance + totalTokenValue;
    const exposurePercent = totalPortfolioValue > 0 ? (totalTokenValue / totalPortfolioValue) * 100 : 0;
    
    let totalPnL = 0;
    if (botState.startingPortfolioValue !== null) {
      totalPnL = totalPortfolioValue - botState.startingPortfolioValue;
    }
    
    return {
      usdc: currentUSDCBalance,
      tokens: currentTokenBalances,
      tokenValues: currentTokenValues,
      totalTokenValue,
      totalPortfolioValue,
      exposure: totalTokenValue,
      exposurePercent,
      maxExposurePercent: 25,
      availableExposure: Math.max(0, (totalPortfolioValue * 0.25) - totalTokenValue),
      pnl: totalPnL,
      pnlPercent: botState.startingPortfolioValue > 0 ? (totalPnL / botState.startingPortfolioValue) * 100 : 0,
      startingPortfolioValue: botState.startingPortfolioValue,
      startingUSDC: botState.startingUSDCBalance,
      startingTokenValue: botState.startingTokenValue
    };
  } catch (error) {
    return null;
  }
}

/**
 * Update market odds
 */
async function updateMarketOdds() {
  if (!botState.currentMarket || !botState.selectedTimeframe) {
    return;
  }

  try {
    const marketData = await getMarketData(botState.currentMarket);
    if (!marketData) return;

    // PRESERVE the correctly scraped opening price - don't let getMarketData overwrite it
    // Check if we already have a scraped opening price (from market switch or initialization)
    const hasScrapedOpeningPrice = botState.currentMarket?.openingPrice?.openPrice && 
                                   botState.currentMarket?.openingPrice?.method === 'web_scraping';
    
    let openingPrice = null;
    let strikePrice = null;
    
    // If we have a scraped opening price, ALWAYS preserve it
    if (hasScrapedOpeningPrice) {
      openingPrice = botState.currentMarket.openingPrice.openPrice;
      strikePrice = openingPrice;
    } else {
      // Keep retrying scraping until we get it - NO FALLBACK MECHANISMS
      // This will retry every 0.5 seconds (same as the update interval)
    const slug = marketData.slug || botState.currentMarket.slug;
    
      if (slug) {
      const isBTCMarket = slug.includes('btc-updown-15m-') || 
                          slug.includes('btc-updown-1h-') ||
                          slug.includes('btc-updown-4h-') ||
                          slug.includes('bitcoin-up-or-down');
      
      if (isBTCMarket) {
        try {
          const webScrapedPrice = await scrapePriceToBeat(slug);
          if (webScrapedPrice) {
            openingPrice = webScrapedPrice;
            strikePrice = webScrapedPrice;
          }
            // If scraping fails or returns null, openingPrice stays null
            // Frontend will show "N/A" until we successfully scrape it
        } catch (error) {
            // Silently fail - will retry on next update (0.5 seconds)
            // No fallback mechanisms - only use scraped price
          }
        }
      }
      // NO FALLBACK - if scraping fails, openingPrice and strikePrice remain null
      // Frontend will display "N/A" until scraping succeeds
    }

    let freshOdds = null;
    const upTokenId = botState.currentMarket.upTokenId || marketData.upTokenId;
    const downTokenId = botState.currentMarket.downTokenId || marketData.downTokenId;
    
    if (upTokenId && downTokenId) {
      const hasActualTokenIds = upTokenId.toString().length > 10 && 
                                downTokenId.toString().length > 10;
      
      if (hasActualTokenIds) {
        try {
          freshOdds = await getLiveOddsFromTokenIds(upTokenId, downTokenId);
        } catch (error) {
          // Silently fail
        }
      }
    }

    const oddsUp = freshOdds?.odds?.up ?? marketData.odds?.up ?? botState.currentMarket.oddsUp;
    const oddsDown = freshOdds?.odds?.down ?? marketData.odds?.down ?? botState.currentMarket.oddsDown;
    
    // Update odds if available
    if (oddsUp !== null && oddsUp !== undefined) {
      botState.currentMarket.oddsUp = oddsUp;
      botState.currentMarket.pmUp = oddsUp;
      botState.currentMarket.oddsDown = oddsDown;
      botState.currentMarket.bestBidAskUp = freshOdds?.bestBidAsk?.up ?? marketData.bestBidAsk?.up ?? botState.currentMarket.bestBidAskUp;
      botState.currentMarket.bestBidAskDown = freshOdds?.bestBidAsk?.down ?? marketData.bestBidAsk?.down ?? botState.currentMarket.bestBidAskDown;
      botState.currentMarket.orderbooks = freshOdds?.orderbooks ?? marketData.orderbooks ?? botState.currentMarket.orderbooks;
      botState.currentMarket.endDate = marketData.endDate || botState.currentMarket.endDate;
    }
      
    // ALWAYS preserve/update opening price if we have it (independent of odds availability)
      if (openingPrice) {
        botState.currentMarket.openingPrice = {
          openPrice: openingPrice,
        openTime: botState.currentMarket?.openingPrice?.openTime || new Date(marketData.startDate || botState.currentMarket.startDate || Date.now()),
          source: 'Chainlink (scraped from Polymarket)',
          method: 'web_scraping'
        };
        botState.currentMarket.strikePrice = openingPrice;
    } else if (hasScrapedOpeningPrice) {
      // Even if openingPrice variable is null, preserve the existing scraped one
      // This shouldn't happen, but just in case
      strikePrice = botState.currentMarket.openingPrice.openPrice;
      botState.currentMarket.strikePrice = strikePrice;
    } else {
      // If we don't have a scraped price, explicitly set to null/undefined
      // This ensures frontend shows "N/A" and we keep retrying
      botState.currentMarket.strikePrice = null;
      // Also clear openingPrice to ensure frontend shows "N/A"
      // Don't keep old/incorrect openingPrice values
      if (!hasScrapedOpeningPrice) {
        botState.currentMarket.openingPrice = null;
      }
    }
  } catch (error) {
    // Silently fail
  }
}

/**
 * Execute trade - wrapper for core module
 */
async function executeTrade(edge, botState) {
  const MIN_EDGE_THRESHOLD = 0.05;
  const edgeValue = edge.action === 'BUY_UP' ? edge.edgeUp : edge.edgeDown;
  
  if (edgeValue < MIN_EDGE_THRESHOLD) return null;
  
  const direction = edge.action === 'BUY_UP' ? 'UP' : 'DOWN';
  
  try {
    const result = await polybotTrader.executeSignal(direction, 'BUY', 5);
    
    if (result?.success && result.filled) {
      const actualUSDValue = result.size * result.price;
      
      const trade = {
        timestamp: Date.now(),
        direction,
        action: 'BUY',
        size: result.size,
        price: result.price,
        usdValue: actualUSDValue,
        orderId: result.orderId,
        edge: edgeValue,
        reason: edge.reason,
        status: 'FILLED',
        verified: true
      };
      
      botState.recentTrades = botState.recentTrades || [];
      botState.recentTrades.unshift(trade);
      if (botState.recentTrades.length > 10) {
        botState.recentTrades.pop();
      }
      
      console.log(`[Server] ✅ Trade FILLED: ${direction} ${result.size?.toFixed(2)} @ $${result.price?.toFixed(4)} ($${actualUSDValue.toFixed(2)})`);
      return result;
    }
  } catch (error) {
    console.error(`[Server] Trade failed: ${error.message}`);
  }
  
  return null;
}

/**
 * Check and redeem previous markets - wrapper for core module
 */
async function checkAndRedeemPreviousMarkets() {
  // This is called periodically by the core trading loop
  // Implementation can be added here if needed
  // For now, polybotTrader handles redemption internally
}

/**
 * Main trading loop - uses core module (ensures changes to npm run live automatically reflect here)
 */
async function tradingLoop() {
  // Use core trading loop with server-specific wrappers
  await coreTradingLoop(
    botState,
    executeTrade,
    updateMarketOdds,
    getWalletStatus,
    broadcast
  );
}

// API Routes

/**
 * Get current bot status
 */
app.get('/api/status', async (req, res) => {
  try {
    const walletStatus = await getWalletStatus();
    const currentPrice = state.getCurrentPrice();
    
    // Create clean state without circular references
    const cleanState = {
      isRunning: botState.isRunning,
      currentMarket: botState.currentMarket,
      selectedTimeframe: botState.selectedTimeframe,
      tradingEnabled: botState.tradingEnabled,
      lastUpdate: botState.lastUpdate,
      recentTrades: botState.recentTrades,
      sessionStartTime: botState.sessionStartTime,
      startingPortfolioValue: botState.startingPortfolioValue,
      startingUSDCBalance: botState.startingUSDCBalance,
      startingTokenValue: botState.startingTokenValue,
      walletStatus,
      currentPrice,
      prediction: botState.currentPrediction,
      signal: botState.currentSignal,
      edge: botState.currentEdge
    };
    
    res.json(cleanState);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Start the bot - replicates npm run live flow
 */
app.post('/api/start', async (req, res) => {
  try {
    const { timeframe, tradingEnabled } = req.body;
    
    if (botState.isRunning) {
      // If bot is already running, stop it first
      console.log('[Server] Bot is already running, stopping it first...');
      if (botState.updateInterval) {
        clearInterval(botState.updateInterval);
        botState.updateInterval = null;
      }
      botState.isRunning = false;
      binanceWS.disconnect();
    }
    
    console.log('[Server] Starting bot - using shared core logic (changes to npm run live automatically reflect here)...');
    
    // Use core initialization (ensures consistency with polybot-live.js)
    try {
      // Verify getContracts is available before initializing
      const { getContracts } = require('./src/utils/contracts');
      if (typeof getContracts !== 'function') {
        throw new Error('getContracts is not a function - check src/utils/contracts.js');
      }
      console.log('[Server]   Verified getContracts is available');
    } catch (error) {
      console.error('[Server] ✗ Contract verification failed:', error.message);
      throw error;
    }
    
    // Initialize bot using core module (same logic as polybot-live.js)
    const resolvedMarket = await coreInitializeBot(botState, timeframe || '15m', tradingEnabled || false);
    
    // Set bot state
    botState.isRunning = true;
    
    console.log(`[Server] [6/6] Starting trading loop...`);
    console.log(`[Server] ✓ Bot started successfully`);
    console.log(`[Server]   Mode: ${tradingEnabled ? 'LIVE TRADING' : 'PAPER TRADING'}`);
    console.log(`[Server]   Timeframe: ${botState.selectedTimeframe}`);
    console.log(`[Server]   Market: ${resolvedMarket.question?.substring(0, 50) || resolvedMarket.slug}`);
    
    // Start update loop (every 0.5 seconds)
    await tradingLoop();
    botState.updateInterval = setInterval(tradingLoop, 500);
    
    // Create a clean state object without circular references
    const cleanState = {
      isRunning: botState.isRunning,
      currentMarket: botState.currentMarket,
      selectedTimeframe: botState.selectedTimeframe,
      tradingEnabled: botState.tradingEnabled,
      lastUpdate: botState.lastUpdate,
      recentTrades: botState.recentTrades ? [...botState.recentTrades] : [],
      sessionStartTime: botState.sessionStartTime,
      startingPortfolioValue: botState.startingPortfolioValue,
      startingUSDCBalance: botState.startingUSDCBalance,
      startingTokenValue: botState.startingTokenValue
    };
    
    broadcast({ type: 'started', data: cleanState });
    
    res.json({ success: true, state: cleanState });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Stop the bot - graceful shutdown like polybot-live.js
 */
app.post('/api/stop', async (req, res) => {
  try {
    console.log('[Server] Shutting down bot...');
    
    if (botState.updateInterval) {
      clearInterval(botState.updateInterval);
      botState.updateInterval = null;
    }
    
    botState.isRunning = false;
    binanceWS.disconnect();
    
    // Show final P&L if trading was enabled (like polybot-live.js line 1143-1176)
    if (botState.tradingEnabled) {
      const finalStatus = await getWalletStatus();
      if (finalStatus) {
        const pnlSign = finalStatus.pnl >= 0 ? '+' : '';
        const sessionDuration = Math.floor((Date.now() - botState.sessionStartTime) / 60000);
        
        console.log(`[Server] SESSION SUMMARY:`);
        console.log(`[Server]   Duration: ${sessionDuration} minutes`);
        console.log(`[Server]   Starting Portfolio: $${botState.startingPortfolioValue?.toFixed(2) || '?'}`);
        console.log(`[Server]   Final Portfolio: $${finalStatus.totalPortfolioValue?.toFixed(2) || '?'}`);
        console.log(`[Server]   SESSION P&L: ${pnlSign}$${finalStatus.pnl?.toFixed(2) || '0.00'} (${pnlSign}${finalStatus.pnlPercent?.toFixed(2) || '0.00'}%)`);
      }
    }
    
    console.log('[Server] ✓ Bot stopped');
    
    // Create a clean state object without circular references
    const cleanState = {
      isRunning: botState.isRunning,
      currentMarket: botState.currentMarket,
      selectedTimeframe: botState.selectedTimeframe,
      tradingEnabled: botState.tradingEnabled,
      lastUpdate: botState.lastUpdate,
      recentTrades: botState.recentTrades ? [...botState.recentTrades] : [],
      sessionStartTime: botState.sessionStartTime,
      startingPortfolioValue: botState.startingPortfolioValue,
      startingUSDCBalance: botState.startingUSDCBalance,
      startingTokenValue: botState.startingTokenValue
    };
    
    broadcast({ type: 'stopped', data: cleanState });
    
    res.json({ success: true, state: cleanState });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Exit a single position
 */
app.post('/api/exit-position', async (req, res) => {
  try {
    const { direction, size } = req.body;
    
    if (!direction || !size) {
      return res.status(400).json({ error: 'Direction and size are required' });
    }
    
    if (!botState.isRunning || !botState.tradingEnabled) {
      return res.status(400).json({ error: 'Bot must be running with trading enabled' });
    }
    
    if (!polybotTrader.initialized) {
      return res.status(400).json({ error: 'Trader not initialized' });
    }
    
    if (!botState.currentMarket?.slug) {
      return res.status(400).json({ error: 'No active market' });
    }
    
    console.log(`[Server] Exiting position: ${direction} ${size} tokens`);
    
    // Ensure market is set
    await polybotTrader.setMarket(botState.selectedTimeframe, botState.currentMarket.slug);
    
    // Execute sell order
    const result = await polybotTrader.executeSignal(direction.toUpperCase(), 'SELL', parseFloat(size));
    
    if (result?.success) {
      console.log(`[Server] ✅ Position exited: ${direction} ${result.size?.toFixed(2)} @ $${result.price?.toFixed(4)}`);
      
      // Add exit trade to recent trades
      const exitTrade = {
        timestamp: Date.now(),
        direction: direction.toUpperCase(),
        action: 'SELL',
        size: result.size,
        price: result.price,
        usdValue: result.size * result.price,
        orderId: result.orderId,
        status: 'FILLED',
        verified: true,
        isExit: true
      };
      
      botState.recentTrades.unshift(exitTrade);
      if (botState.recentTrades.length > 10) {
        botState.recentTrades.pop();
      }
      
      // Broadcast update
      broadcast({
        type: 'position_exited',
        data: {
          trade: exitTrade,
          timestamp: Date.now()
        }
      });
      
      res.json({ success: true, result });
    } else {
      res.status(500).json({ error: result?.error || 'Failed to exit position' });
    }
  } catch (error) {
    console.error('[Server] Error exiting position:', error.message);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Exit all positions
 */
app.post('/api/exit-all', async (req, res) => {
  try {
    if (!botState.isRunning || !botState.tradingEnabled) {
      return res.status(400).json({ error: 'Bot must be running with trading enabled' });
    }
    
    if (!polybotTrader.initialized) {
      return res.status(400).json({ error: 'Trader not initialized' });
    }
    
    if (!botState.currentMarket?.slug) {
      return res.status(400).json({ error: 'No active market' });
    }
    
    console.log(`[Server] Exiting all positions...`);
    
    // Ensure market is set
    await polybotTrader.setMarket(botState.selectedTimeframe, botState.currentMarket.slug);
    
    // Close all positions
    const results = await polybotTrader.closeAllPositions();
    
    const exitedTrades = [];
    
    if (results.UP?.success) {
      const exitTrade = {
        timestamp: Date.now(),
        direction: 'UP',
        action: 'SELL',
        size: results.UP.size,
        price: results.UP.price,
        usdValue: results.UP.value,
        orderId: results.UP.orderId,
        status: 'FILLED',
        verified: true,
        isExit: true
      };
      exitedTrades.push(exitTrade);
      botState.recentTrades.unshift(exitTrade);
    }
    
    if (results.DOWN?.success) {
      const exitTrade = {
        timestamp: Date.now(),
        direction: 'DOWN',
        action: 'SELL',
        size: results.DOWN.size,
        price: results.DOWN.price,
        usdValue: results.DOWN.value,
        orderId: results.DOWN.orderId,
        status: 'FILLED',
        verified: true,
        isExit: true
      };
      exitedTrades.push(exitTrade);
      botState.recentTrades.unshift(exitTrade);
    }
    
    // Keep only last 10 trades
    if (botState.recentTrades.length > 10) {
      botState.recentTrades = botState.recentTrades.slice(0, 10);
    }
    
    console.log(`[Server] ✅ Exited ${exitedTrades.length} position(s)`);
    
    // Broadcast update
    broadcast({
      type: 'all_positions_exited',
      data: {
        trades: exitedTrades,
        timestamp: Date.now()
      }
    });
    
    res.json({ success: true, results, exitedTrades });
  } catch (error) {
    console.error('[Server] Error exiting all positions:', error.message);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get available timeframes
 */
app.get('/api/timeframes', (req, res) => {
  res.json([
    { value: '15m', label: '15 minutes' },
    { value: '1h', label: '1 hour' },
    { value: '4h', label: '4 hours' },
    { value: 'daily', label: 'Daily' },
    { value: 'weekly', label: 'Weekly' },
    { value: 'monthly', label: 'Monthly' }
  ]);
});

/**
 * Get POLYBOT-MIND model info
 */
app.get('/api/model-info', (req, res) => {
  res.json(getModelInfo());
});

/**
 * Get current POLYBOT-MIND signal
 */
app.get('/api/mind-signal', (req, res) => {
  res.json({
    mindSignal: botState.mindSignal || null,
    modelInfo: getModelInfo(),
    timestamp: Date.now()
  });
});

// Serve React app for all other routes (only if build exists)
if (fs.existsSync(buildPath)) {
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'frontend/build', 'index.html'));
  });
} else {
  app.get('*', (req, res) => {
    res.json({ 
      message: 'Polybot API Server',
      note: 'Frontend build not found. Run "npm run frontend" in another terminal for development, or "npm run frontend:build" for production.',
      api: {
        status: '/api/status',
        start: 'POST /api/start',
        stop: 'POST /api/stop',
        timeframes: '/api/timeframes'
      }
    });
  });
}

const PORT = process.env.PORT || 3001;

server.listen(PORT, () => {
  console.log(`🚀 Polybot API Server running on http://localhost:${PORT}`);
  console.log(`📡 WebSocket server ready for connections`);
}).on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n❌ Port ${PORT} is already in use!`);
    console.error(`\nOptions:`);
    console.error(`  1. Kill the process using port ${PORT}:`);
    console.error(`     lsof -ti:${PORT} | xargs kill -9`);
    console.error(`  2. Use a different port:`);
    console.error(`     PORT=3002 npm run server`);
    console.error(`\n`);
    process.exit(1);
  } else {
    throw err;
  }
});

