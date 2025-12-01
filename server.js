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
const { processEdge } = require('./src/bot/strategy');
const { findMarketsByTimeframe, getMarketData } = require('./src/polymarket/market_monitor');
const { getLiveOddsFromTokenIds } = require('./src/polymarket/odds');
const { scrapePriceToBeat } = require('./src/polymarket/web_scraper');
const { getMarketBySlug } = require('./src/polymarket/gamma');
const polybotTrader = require('./src/bot/polybot-trader');
const { ethers } = require('ethers');

const USDC_E_CONTRACT = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174';
const ERC20_ABI = ['function balanceOf(address) view returns (uint256)'];

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(cors());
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
  
  // Send current state immediately
  ws.send(JSON.stringify({ type: 'state', data: botState }));
  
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

    let openingPrice = botState.currentMarket?.openingPrice?.openPrice || null;
    let strikePrice = botState.currentMarket?.strikePrice || marketData.strikePrice;
    const slug = marketData.slug || botState.currentMarket.slug;
    
    if (!openingPrice && slug) {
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
        } catch (error) {
          // Silently fail
        }
      }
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
    
    if (oddsUp !== null && oddsUp !== undefined) {
      botState.currentMarket.oddsUp = oddsUp;
      botState.currentMarket.pmUp = oddsUp;
      botState.currentMarket.oddsDown = oddsDown;
      botState.currentMarket.bestBidAskUp = freshOdds?.bestBidAsk?.up ?? marketData.bestBidAsk?.up ?? botState.currentMarket.bestBidAskUp;
      botState.currentMarket.bestBidAskDown = freshOdds?.bestBidAsk?.down ?? marketData.bestBidAsk?.down ?? botState.currentMarket.bestBidAskDown;
      botState.currentMarket.orderbooks = freshOdds?.orderbooks ?? marketData.orderbooks ?? botState.currentMarket.orderbooks;
      botState.currentMarket.endDate = marketData.endDate || botState.currentMarket.endDate;
      
      if (openingPrice) {
        botState.currentMarket.openingPrice = {
          openPrice: openingPrice,
          openTime: new Date(marketData.startDate || botState.currentMarket.startDate),
          source: 'Chainlink (scraped from Polymarket)',
          method: 'web_scraping'
        };
        botState.currentMarket.strikePrice = openingPrice;
      }
    }
  } catch (error) {
    // Silently fail
  }
}

/**
 * Check if market has expired (like polybot-live.js line 251-257)
 */
function isMarketExpired(market) {
  if (!market || !market.endDate) {
    return false;
  }
  const endTime = new Date(market.endDate).getTime();
  return endTime <= Date.now();
}

/**
 * Main trading loop - replicates polybot-live.js tradingLoop
 */
async function tradingLoop() {
  if (!botState.isRunning) return;
  
  try {
    // Check market expiration (like polybot-live.js line 741-744)
    if (isMarketExpired(botState.currentMarket)) {
      console.log('[Server] Market expired, switching to next market...');
      // TODO: Implement market switching
      return;
    }
    
    // Update market odds
    await updateMarketOdds();
    
    // Get current price
    const currentPrice = state.getCurrentPrice();
    if (!currentPrice) return;
    
    // Get strike price
    const strikePrice = botState.currentMarket?.openingPrice?.openPrice || botState.currentMarket?.strikePrice;
    
    // Generate prediction
    const prediction = predict(strikePrice);
    if (!prediction?.pUp) return;
    
    const pmUp = botState.currentMarket?.oddsUp ?? botState.currentMarket?.pmUp ?? null;
    if (pmUp === null) return;
    
    // Calculate time remaining
    let timeRemainingMs = null;
    let marketDurationMs = null;
    if (botState.currentMarket?.endDate && botState.currentMarket?.startDate) {
      const endTime = new Date(botState.currentMarket.endDate).getTime();
      const startTime = new Date(botState.currentMarket.startDate).getTime();
      timeRemainingMs = endTime - Date.now();
      marketDurationMs = endTime - startTime;
    } else if (botState.currentMarket?.endDate) {
      const endTime = new Date(botState.currentMarket.endDate).getTime();
      timeRemainingMs = endTime - Date.now();
      const timeframeDurations = {
        '15m': 15 * 60 * 1000,
        '1h': 60 * 60 * 1000,
        '4h': 4 * 60 * 60 * 1000,
        'daily': 24 * 60 * 60 * 1000,
        'weekly': 7 * 24 * 60 * 60 * 1000
      };
      marketDurationMs = timeframeDurations[botState.selectedTimeframe] || 15 * 60 * 1000;
    }
    
    // Get orderbook data
    const orderbookUp = botState.currentMarket?.orderbooks?.up || null;
    const orderbookDown = botState.currentMarket?.orderbooks?.down || null;
    
    // Process edge using strategy module
    const signal = processEdge(prediction, pmUp, {
      marketId: botState.currentMarket?.marketId || botState.currentMarket?.id,
      marketSlug: botState.currentMarket?.slug || null,
      marketTimeframe: botState.selectedTimeframe || null,
      currentPrice,
      strikePrice,
      timeRemainingMs,
      marketDurationMs,
      orderbookUp,
      orderbookDown
    });
    
    const edge = signal.edge;
    
    // Execute trade if enabled (like polybot-live.js line 809-811)
    if (botState.tradingEnabled && edge.stable && (edge.action === 'BUY_UP' || edge.action === 'BUY_DOWN')) {
      const direction = edge.action === 'BUY_UP' ? 'UP' : 'DOWN';
      const edgeValue = edge.action === 'BUY_UP' ? edge.edgeUp : edge.edgeDown;
      
      // Check minimum edge threshold (like polybot-live.js line 666)
      const MIN_EDGE_THRESHOLD = 0.05;
      if (edgeValue >= MIN_EDGE_THRESHOLD) {
        try {
          const result = await polybotTrader.executeSignal(direction, 'BUY', 5);
          
          if (result?.success && result.filled) {
            const actualUSDValue = result.size * result.price;
            
            // Track trade (like polybot-live.js line 696-712)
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
            
            botState.recentTrades.unshift(trade);
            if (botState.recentTrades.length > 10) {
              botState.recentTrades.pop();
            }
            
            console.log(`[Server] ✅ Trade FILLED: ${direction} ${result.size?.toFixed(2)} @ $${result.price?.toFixed(4)} ($${actualUSDValue.toFixed(2)})`);
          }
        } catch (error) {
          console.error(`[Server] Trade failed: ${error.message}`);
        }
      }
    }
    
    // Get wallet status
    const walletStatus = await getWalletStatus();
    
    // Update state
    botState.lastUpdate = Date.now();
    botState.currentPrediction = prediction;
    botState.currentSignal = signal;
    botState.currentEdge = edge;
    botState.walletStatus = walletStatus;
    botState.currentPrice = currentPrice;
    
    // Broadcast update
    broadcast({
      type: 'update',
      data: {
        currentPrice,
        strikePrice,
        prediction,
        edge,
        signal,
        market: botState.currentMarket,
        walletStatus,
        recentTrades: botState.recentTrades,
        timestamp: Date.now()
      }
    });
    
  } catch (error) {
    console.error('Error in trading loop:', error.message);
  }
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
    
    console.log('[Server] Starting bot - replicating npm run live flow...');
    
    // Step 1: Initialize polybot trader (like polybot-live.js line 1024)
    console.log('[Server] [1/6] Initializing trader...');
    if (!polybotTrader.initialized) {
      try {
        // Verify getContracts is available before initializing
        const { getContracts } = require('./src/utils/contracts');
        if (typeof getContracts !== 'function') {
          throw new Error('getContracts is not a function - check src/utils/contracts.js');
        }
        console.log('[Server]   Verified getContracts is available');
        
        await polybotTrader.initialize();
        console.log('[Server] ✓ Trader initialized');
        console.log(`[Server]   Wallet: ${polybotTrader.wallet?.address}`);
      } catch (error) {
        console.error('[Server] ✗ Trader initialization failed:', error.message);
        console.error('[Server]   Stack:', error.stack);
        throw error;
      }
    }
    
    // Record starting balance for P&L tracking (like polybot-live.js line 1029-1033)
    botState.sessionStartTime = Date.now();
    const usdcContract = new ethers.Contract(USDC_E_CONTRACT, ERC20_ABI, polybotTrader.provider);
    const usdcBalance = await usdcContract.balanceOf(polybotTrader.wallet.address);
    botState.startingUSDCBalance = parseFloat(ethers.formatUnits(usdcBalance, 6));
    console.log(`[Server]   Starting USDC.e: $${botState.startingUSDCBalance.toFixed(2)}`);
    
    // Step 2: Initialize Binance data (like polybot-live.js line 1036-1038)
    console.log('[Server] [2/6] Fetching historical BTC data...');
    await binanceREST.coldStart();
    console.log('[Server] ✓ Historical data loaded');
    
    // Step 3: Connect WebSocket (like polybot-live.js line 1041-1044)
    console.log('[Server] [3/6] Connecting to Binance WebSocket...');
    binanceWS.connect();
    await new Promise(resolve => setTimeout(resolve, 3000));
    console.log('[Server] ✓ WebSocket connected');
    
    // Step 4: Find market (like polybot-live.js line 1052-1058)
    console.log(`[Server] [4/6] Finding ${timeframe || '15m'} market...`);
    const markets = await findMarketsByTimeframe(timeframe || '15m');
    if (!markets || markets.length === 0) {
      return res.status(400).json({ error: `No ${timeframe} markets found` });
    }
    
    const latestMarket = markets[0];
    console.log(`[Server] ✓ Found: ${latestMarket.question || latestMarket.slug}`);
    
    // Step 5: Setup market with comprehensive data (like polybot-live.js findAndSetupMarket)
    let resolvedMarket = latestMarket;
    
    if (latestMarket.slug) {
      console.log(`[Server]   Resolving market via getMarketBySlug...`);
      try {
        const marketWithTokenIds = await getMarketBySlug(latestMarket.slug);
        if (marketWithTokenIds && marketWithTokenIds.upTokenId && marketWithTokenIds.downTokenId) {
          resolvedMarket = { ...latestMarket, ...marketWithTokenIds };
          console.log(`[Server]   ✓ Token IDs resolved`);
        }
      } catch (error) {
        console.log(`[Server]   Could not resolve via slug: ${error.message}`);
      }
    }
    
    const marketData = await getMarketData(resolvedMarket);
    if (marketData) {
      Object.assign(resolvedMarket, marketData);
    }
    
    // Get opening price (like polybot-live.js line 328-356)
    const slug = resolvedMarket.slug;
    if (slug) {
      const isBTCMarket = slug.includes('btc-updown-15m-') || 
                          slug.includes('btc-updown-1h-') ||
                          slug.includes('btc-updown-4h-') ||
                          slug.includes('bitcoin-up-or-down');
      
      if (isBTCMarket) {
        console.log(`[Server]   Scraping opening price from ${slug}...`);
        try {
          const webScrapedPrice = await scrapePriceToBeat(slug);
          if (webScrapedPrice) {
            resolvedMarket.openingPrice = {
              openPrice: webScrapedPrice,
              openTime: new Date(marketData?.startDate || new Date()),
              source: 'Chainlink (scraped from Polymarket)',
              method: 'web_scraping'
            };
            resolvedMarket.strikePrice = webScrapedPrice;
            console.log(`[Server]   ✓ Opening price: $${webScrapedPrice.toLocaleString()} (Chainlink)`);
          }
        } catch (error) {
          console.log(`[Server]   Could not scrape price: ${error.message}`);
        }
      }
    }
    
    // Get fresh odds (like polybot-live.js line 358-380)
    const upTokenId = resolvedMarket.upTokenId;
    const downTokenId = resolvedMarket.downTokenId;
    
    if (upTokenId && downTokenId) {
      const hasActualTokenIds = upTokenId.toString().length > 10 && 
                                downTokenId.toString().length > 10;
      
      if (hasActualTokenIds) {
        console.log(`[Server]   Fetching live odds from CLOB...`);
        try {
          const freshOdds = await getLiveOddsFromTokenIds(upTokenId, downTokenId);
          if (freshOdds?.odds?.up !== null) {
            resolvedMarket.oddsUp = freshOdds.odds.up;
            resolvedMarket.pmUp = freshOdds.odds.up;
            resolvedMarket.oddsDown = freshOdds.odds.down;
            resolvedMarket.bestBidAskUp = freshOdds.bestBidAsk?.up;
            resolvedMarket.bestBidAskDown = freshOdds.bestBidAsk?.down;
            console.log(`[Server]   ✓ UP: ${(freshOdds.odds.up * 100).toFixed(1)}% | DOWN: ${(freshOdds.odds.down * 100).toFixed(1)}%`);
          }
        } catch (error) {
          console.log(`[Server]   Could not fetch odds: ${error.message}`);
        }
      }
    }
    
    // Step 6: Set market in trader and calculate starting portfolio (like polybot-live.js line 1061-1097)
    console.log(`[Server] [5/6] Setting up trading...`);
    if (tradingEnabled && resolvedMarket.slug) {
      try {
        await polybotTrader.setMarket(timeframe || '15m', resolvedMarket.slug);
        console.log(`[Server]   Calculating starting portfolio value...`);
        
        const balances = await polybotTrader.getBalances();
        const upOdds = resolvedMarket.oddsUp ?? 0.5;
        const downOdds = resolvedMarket.oddsDown ?? 0.5;
        
        const upValue = balances.UP * upOdds;
        const downValue = balances.DOWN * downOdds;
        botState.startingTokenValue = upValue + downValue;
        botState.startingPortfolioValue = botState.startingUSDCBalance + botState.startingTokenValue;
        
        console.log(`[Server]   Starting Portfolio:`);
        console.log(`[Server]     USDC.e:  $${botState.startingUSDCBalance.toFixed(2)}`);
        if (balances.UP > 0 || balances.DOWN > 0) {
          console.log(`[Server]     UP tokens: ${balances.UP.toFixed(2)} ($${upValue.toFixed(2)})`);
          console.log(`[Server]     DOWN tokens: ${balances.DOWN.toFixed(2)} ($${downValue.toFixed(2)})`);
        }
        console.log(`[Server]     Total:   $${botState.startingPortfolioValue.toFixed(2)}`);
      } catch (error) {
        console.log(`[Server]   Could not set market in trader: ${error.message}`);
        botState.startingPortfolioValue = botState.startingUSDCBalance;
        botState.startingTokenValue = 0;
      }
    } else {
      botState.startingPortfolioValue = botState.startingUSDCBalance;
      botState.startingTokenValue = 0;
    }
    
    // Set bot state
    botState.isRunning = true;
    botState.currentMarket = resolvedMarket;
    botState.selectedTimeframe = timeframe || '15m';
    botState.tradingEnabled = tradingEnabled || false;
    
    console.log(`[Server] [6/6] Starting trading loop...`);
    console.log(`[Server] ✓ Bot started successfully`);
    console.log(`[Server]   Mode: ${tradingEnabled ? 'LIVE TRADING' : 'PAPER TRADING'}`);
    console.log(`[Server]   Timeframe: ${botState.selectedTimeframe}`);
    console.log(`[Server]   Market: ${resolvedMarket.question?.substring(0, 50) || resolvedMarket.slug}`);
    
    // Start update loop (like polybot-live.js line 1122)
    await tradingLoop();
    botState.updateInterval = setInterval(tradingLoop, 5000);
    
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

