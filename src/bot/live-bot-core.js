/**
 * LIVE BOT CORE - Shared logic for polybot-live.js and server.js
 * 
 * This module contains the core bot logic that both the CLI and API server use.
 * Any changes here will automatically reflect in both npm run live and the frontend.
 * 
 * NOW POWERED BY: POLYBOT-MIND FINAL
 * - Data-driven strategies from historical analysis
 * - BTCMIND integration for directional confirmation
 * - No stop loss (odds volatility is noise)
 * - Target 100% (market resolution)
 */

const binanceWS = require('../data/binance_ws');
const binanceREST = require('../data/binance_rest');
const state = require('../data/state');
const { predict } = require('../model/prediction');
// Use POLYBOT-MIND FINAL strategy instead of old Module 2
const { processSignal, processEdge, getModelInfo } = require('./strategy_mind');
const { findMarketsByTimeframe, getMarketData } = require('../polymarket/market_monitor');
const { getLiveOddsFromTokenIds } = require('../polymarket/odds');
const { scrapePriceToBeat } = require('../polymarket/web_scraper');
const { getMarketBySlug } = require('../polymarket/gamma');
const polybotTrader = require('./polybot-trader');
const { ethers } = require('ethers');

// Log model info on load
const modelInfo = getModelInfo();
console.log(`[BotCore] Loaded ${modelInfo.name} v${modelInfo.version}`);

const USDC_E_CONTRACT = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174';
const ERC20_ABI = ['function balanceOf(address) view returns (uint256)'];

/**
 * Check if market has expired
 */
function isMarketExpired(market) {
  if (!market || !market.endDate) {
    return false;
  }
  const endTime = new Date(market.endDate).getTime();
  return endTime <= Date.now();
}

/**
 * Switch to next market when current one expires
 */
async function switchToNextMarket(botState, updateMarketOdds, broadcast) {
  console.log('[BotCore] Market expired, finding next market...');
  
  const markets = await findMarketsByTimeframe(botState.selectedTimeframe);
  if (!markets || markets.length === 0) {
    console.log('[BotCore] No markets found for timeframe:', botState.selectedTimeframe);
    return;
  }

  const latestMarket = markets[0];
  let resolvedMarket = latestMarket;

  // Resolve market data
  if (latestMarket.slug) {
    try {
      const marketWithTokenIds = await getMarketBySlug(latestMarket.slug);
      if (marketWithTokenIds && marketWithTokenIds.upTokenId && marketWithTokenIds.downTokenId) {
        resolvedMarket = { ...latestMarket, ...marketWithTokenIds };
      }
    } catch (error) {
      console.log(`[BotCore] Could not resolve via slug: ${error.message}`);
    }
  }

  const marketData = await getMarketData(resolvedMarket);
  if (marketData) {
    // Exclude strikePrice from marketData - we only want scraped prices, not parsed ones
    const { strikePrice: _, ...marketDataWithoutStrikePrice } = marketData;
    Object.assign(resolvedMarket, marketDataWithoutStrikePrice);
  }

  // Get opening price - NO FALLBACK MECHANISMS
  // Only use scraped price. If scraping fails, leave it null/undefined.
  // The updateMarketOdds function will keep retrying every 0.5 seconds until it succeeds.
  if (resolvedMarket.slug) {
    const isBTCMarket = resolvedMarket.slug.includes('btc-updown-') || 
                        resolvedMarket.slug.includes('bitcoin-up-or-down');
    if (isBTCMarket) {
      try {
        const webScrapedPrice = await scrapePriceToBeat(resolvedMarket.slug);
        if (webScrapedPrice) {
          resolvedMarket.openingPrice = {
            openPrice: webScrapedPrice,
            openTime: new Date(),
            source: 'Chainlink (scraped from Polymarket)',
            method: 'web_scraping'
          };
          resolvedMarket.strikePrice = webScrapedPrice;
        } else {
          // Explicitly clear strikePrice if scraping returned null
          resolvedMarket.strikePrice = null;
          resolvedMarket.openingPrice = null;
        }
        // If scraping fails or returns null, don't set anything
        // updateMarketOdds will keep retrying every 0.5 seconds
      } catch (error) {
        console.log(`[BotCore] Could not scrape price: ${error.message} - will retry in updateMarketOdds`);
        // Explicitly clear strikePrice and openingPrice if scraping failed
        resolvedMarket.strikePrice = null;
        resolvedMarket.openingPrice = null;
      }
    } else {
      // Not a BTC market - clear strikePrice and openingPrice
      resolvedMarket.strikePrice = null;
      resolvedMarket.openingPrice = null;
    }
  }

  // Get fresh odds
  const upTokenId = resolvedMarket.upTokenId;
  const downTokenId = resolvedMarket.downTokenId;
  if (upTokenId && downTokenId) {
    try {
      const freshOdds = await getLiveOddsFromTokenIds(upTokenId, downTokenId);
      if (freshOdds?.odds?.up !== null) {
        resolvedMarket.oddsUp = freshOdds.odds.up;
        resolvedMarket.pmUp = freshOdds.odds.up;
        resolvedMarket.oddsDown = freshOdds.odds.down;
        resolvedMarket.bestBidAskUp = freshOdds.bestBidAsk?.up;
        resolvedMarket.bestBidAskDown = freshOdds.bestBidAsk?.down;
      }
    } catch (error) {
      console.log(`[BotCore] Could not fetch odds: ${error.message}`);
    }
  }

  botState.currentMarket = resolvedMarket;
  
  if (botState.tradingEnabled && resolvedMarket.slug) {
    try {
      await polybotTrader.setMarket(botState.selectedTimeframe, resolvedMarket.slug);
    } catch (error) {
      console.log(`[BotCore] Could not set market in trader: ${error.message}`);
    }
  }

  console.log(`[BotCore] Switched to new market: ${resolvedMarket.question || resolvedMarket.slug}`);
  
  // Broadcast market change
  if (broadcast) {
    broadcast({ 
      type: 'market_changing',
      data: { 
        message: 'Switched to new market',
        market: resolvedMarket,
        timestamp: Date.now()
      }
    });
  }
}

/**
 * Main trading loop - core logic shared by CLI and API
 */
async function tradingLoop(botState, executeTrade, updateMarketOdds, getWalletStatus, broadcast) {
  if (!botState.isRunning) return;

  try {
    // Check market expiration
    if (isMarketExpired(botState.currentMarket)) {
      await switchToNextMarket(botState, updateMarketOdds, broadcast);
      return;
    }

    // Update market odds (always update, even if prediction fails)
    await updateMarketOdds();

    // Get current price
    const currentPrice = state.getCurrentPrice();
    
    // Get strike price - only use scraped opening price, no fallbacks
    // If scraping hasn't succeeded yet, strikePrice will be null and prediction won't run
    const strikePrice = botState.currentMarket?.openingPrice?.openPrice || null;

    // Get market odds
    const pmUp = botState.currentMarket?.oddsUp ?? botState.currentMarket?.pmUp ?? null;
    
    // Always update current price in bot state if available
    if (currentPrice !== null && currentPrice !== undefined) {
      botState.currentPrice = currentPrice;
    }

    // Generate prediction (but don't fail if it doesn't work)
    let prediction = null;
    if (strikePrice) {
      try {
        prediction = predict(strikePrice);
      } catch (error) {
        console.error('[BotCore] Prediction error:', error.message);
      }
    }
    
    // ALWAYS broadcast price and market odds updates every loop iteration
    // This ensures frontend gets updates every 0.5 seconds even if prediction fails
    if (broadcast && (currentPrice !== null && currentPrice !== undefined || botState.currentMarket)) {
      const walletStatus = await getWalletStatus();
      botState.walletStatus = walletStatus;
      
      // Broadcast with available data (price, odds, market) even if prediction/edge not ready
      broadcast({
        type: 'update',
        data: {
          currentPrice: currentPrice || botState.currentPrice,
          strikePrice,
          prediction: prediction || botState.currentPrediction,
          edge: botState.currentEdge,
          signal: botState.currentSignal,
          market: botState.currentMarket,
          walletStatus,
          recentTrades: botState.recentTrades || [],
          ...Object.fromEntries(
            Object.entries(botState).filter(([key]) => 
              !['updateInterval'].includes(key)
            )
          ),
          timestamp: Date.now()
        }
      });
    }
    
    // If we don't have essential data, exit early (but we've already broadcasted)
    if (!currentPrice || !prediction?.pUp || pmUp === null) {
      return;
    }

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
    
    // Get spread data
    const spreadUp = botState.currentMarket?.bestBidAskUp ? 
      (botState.currentMarket.bestBidAskUp.ask - botState.currentMarket.bestBidAskUp.bid) : 0.02;
    const spreadDown = botState.currentMarket?.bestBidAskDown ? 
      (botState.currentMarket.bestBidAskDown.ask - botState.currentMarket.bestBidAskDown.bid) : 0.02;

    // Process signal using POLYBOT-MIND FINAL
    const marketData = {
      oddsUp: pmUp,
      oddsDown: 1 - pmUp,
      btcPrice: currentPrice,
      strikePrice,
      timeRemainingMs,
      marketDurationMs,
      spreadUp,
      spreadDown,
      bestBidUp: botState.currentMarket?.bestBidAskUp?.bid,
      bestAskUp: botState.currentMarket?.bestBidAskUp?.ask,
      bestBidDown: botState.currentMarket?.bestBidAskDown?.bid,
      bestAskDown: botState.currentMarket?.bestBidAskDown?.ask,
      priceVsStrike: strikePrice ? currentPrice - strikePrice : null,
      priceVsStrikePercent: strikePrice ? ((currentPrice - strikePrice) / strikePrice) * 100 : null
    };
    
    const signal = processSignal(marketData, {
      marketId: botState.currentMarket?.marketId || botState.currentMarket?.id,
      marketSlug: botState.currentMarket?.slug || null,
      marketTimeframe: botState.selectedTimeframe || null
    });

    const edge = signal.edge;
    
    // Store POLYBOT-MIND signal info in botState for frontend
    botState.mindSignal = {
      direction: signal.direction,
      confidence: signal.confidence,
      rule: signal.rule,
      entry: signal.entry,
      target: signal.target,
      stopLoss: signal.stopLoss,
      reasoning: signal.reasoning,
      warnings: signal.warnings
    };

    // Execute trade if enabled
    if (botState.tradingEnabled && executeTrade && edge.stable && (edge.action === 'BUY_UP' || edge.action === 'BUY_DOWN')) {
      await executeTrade(edge, botState);
    }

    // Update bot state
    botState.lastUpdate = Date.now();
    botState.currentPrediction = prediction;
    botState.currentSignal = signal;
    botState.currentEdge = edge;
    botState.currentPrice = currentPrice;

    // Broadcast update with all available data
    if (broadcast) {
      const walletStatus = await getWalletStatus();
      botState.walletStatus = walletStatus;
      
      // Broadcast all state data dynamically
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
          recentTrades: botState.recentTrades || [],
          // POLYBOT-MIND FINAL signal
          mindSignal: botState.mindSignal,
          modelInfo: getModelInfo(),
          // Include any other botState fields dynamically
          ...Object.fromEntries(
            Object.entries(botState).filter(([key]) => 
              !['updateInterval'].includes(key) // Exclude non-serializable fields
            )
          ),
          timestamp: Date.now()
        }
      });
    }

  } catch (error) {
    console.error('[BotCore] Error in trading loop:', error.message);
    if (broadcast) {
      broadcast({
        type: 'error',
        data: {
          message: error.message,
          timestamp: Date.now()
        }
      });
    }
  }
}

/**
 * Initialize bot - shared initialization logic
 */
async function initializeBot(botState, timeframe, tradingEnabled) {
  // Step 1: Initialize polybot trader
  if (!polybotTrader.initialized) {
    await polybotTrader.initialize();
  }

  // Step 2: Initialize Binance data
  await binanceREST.coldStart();

  // Step 3: Connect WebSocket
  binanceWS.connect();
  await new Promise(resolve => setTimeout(resolve, 3000));

  // Record starting balance
  botState.sessionStartTime = Date.now();
  const usdcContract = new ethers.Contract(USDC_E_CONTRACT, ERC20_ABI, polybotTrader.provider);
  const usdcBalance = await usdcContract.balanceOf(polybotTrader.wallet.address);
  botState.startingUSDCBalance = parseFloat(ethers.formatUnits(usdcBalance, 6));

  // Step 4: Find market
  const markets = await findMarketsByTimeframe(timeframe || '15m');
  if (!markets || markets.length === 0) {
    throw new Error(`No ${timeframe} markets found`);
  }

  const latestMarket = markets[0];
  let resolvedMarket = latestMarket;

  // Resolve market data (same as polybot-live.js)
  if (latestMarket.slug) {
    try {
      const marketWithTokenIds = await getMarketBySlug(latestMarket.slug);
      if (marketWithTokenIds && marketWithTokenIds.upTokenId && marketWithTokenIds.downTokenId) {
        resolvedMarket = { ...latestMarket, ...marketWithTokenIds };
      }
    } catch (error) {
      console.log(`[BotCore] Could not resolve via slug: ${error.message}`);
    }
  }

  const marketData = await getMarketData(resolvedMarket);
  if (marketData) {
    // Exclude strikePrice from marketData - we only want scraped prices, not parsed ones
    const { strikePrice: _, ...marketDataWithoutStrikePrice } = marketData;
    Object.assign(resolvedMarket, marketDataWithoutStrikePrice);
  }

  // Get opening price - NO FALLBACK MECHANISMS
  // Only use scraped price. If scraping fails, leave it null/undefined.
  // The updateMarketOdds function will keep retrying every 0.5 seconds until it succeeds.
  if (resolvedMarket.slug) {
    const isBTCMarket = resolvedMarket.slug.includes('btc-updown-') || 
                        resolvedMarket.slug.includes('bitcoin-up-or-down');
    if (isBTCMarket) {
      try {
        const webScrapedPrice = await scrapePriceToBeat(resolvedMarket.slug);
        if (webScrapedPrice) {
          resolvedMarket.openingPrice = {
            openPrice: webScrapedPrice,
            openTime: new Date(),
            source: 'Chainlink (scraped from Polymarket)',
            method: 'web_scraping'
          };
          resolvedMarket.strikePrice = webScrapedPrice;
        } else {
          // Explicitly clear strikePrice if scraping returned null
          resolvedMarket.strikePrice = null;
          resolvedMarket.openingPrice = null;
        }
        // If scraping fails or returns null, don't set anything
        // updateMarketOdds will keep retrying every 0.5 seconds
      } catch (error) {
        console.log(`[BotCore] Could not scrape price: ${error.message} - will retry in updateMarketOdds`);
        // Explicitly clear strikePrice and openingPrice if scraping failed
        resolvedMarket.strikePrice = null;
        resolvedMarket.openingPrice = null;
      }
    } else {
      // Not a BTC market - clear strikePrice and openingPrice
      resolvedMarket.strikePrice = null;
      resolvedMarket.openingPrice = null;
    }
  }

  // Get fresh odds
  const upTokenId = resolvedMarket.upTokenId;
  const downTokenId = resolvedMarket.downTokenId;
  if (upTokenId && downTokenId) {
    try {
      const freshOdds = await getLiveOddsFromTokenIds(upTokenId, downTokenId);
      if (freshOdds?.odds?.up !== null) {
        resolvedMarket.oddsUp = freshOdds.odds.up;
        resolvedMarket.pmUp = freshOdds.odds.up;
        resolvedMarket.oddsDown = freshOdds.odds.down;
        resolvedMarket.bestBidAskUp = freshOdds.bestBidAsk?.up;
        resolvedMarket.bestBidAskDown = freshOdds.bestBidAsk?.down;
      }
    } catch (error) {
      console.log(`[BotCore] Could not fetch odds: ${error.message}`);
    }
  }

  // Set market in trader
  if (tradingEnabled && resolvedMarket.slug) {
    try {
      await polybotTrader.setMarket(timeframe, resolvedMarket.slug);
      const balances = await polybotTrader.getBalances();
      const upOdds = resolvedMarket?.oddsUp ?? 0.5;
      const downOdds = resolvedMarket?.oddsDown ?? 0.5;
      const upValue = balances.UP * upOdds;
      const downValue = balances.DOWN * downOdds;
      botState.startingTokenValue = upValue + downValue;
      botState.startingPortfolioValue = botState.startingUSDCBalance + botState.startingTokenValue;
    } catch (error) {
      console.log(`[BotCore] Could not set market in trader: ${error.message}`);
      botState.startingPortfolioValue = botState.startingUSDCBalance;
      botState.startingTokenValue = 0;
    }
  } else {
    botState.startingPortfolioValue = botState.startingUSDCBalance;
    botState.startingTokenValue = 0;
  }

  botState.currentMarket = resolvedMarket;
  botState.selectedTimeframe = timeframe || '15m';
  botState.tradingEnabled = tradingEnabled || false;

  return resolvedMarket;
}

module.exports = {
  tradingLoop,
  initializeBot,
  isMarketExpired,
  switchToNextMarket
};


