/**
 * Test Run Bot - Automated Trading Bot
 * Combines Module 2 analysis with Module 4 trading execution
 * - Selects market based on timeframe
 * - Analyzes market continuously
 * - Executes trades when edge is found
 * - Monitors positions and executes exits when recommended
 */

const readline = require('readline');
const binanceWS = require('./src/data/binance_ws');
const binanceREST = require('./src/data/binance_rest');
const state = require('./src/data/state');
const { extractFeatures } = require('./src/model/features');
const { predict } = require('./src/model/prediction');
const { calculateEdge } = require('./src/model/edge');
const { processEdge } = require('./src/bot/strategy'); // NEW: Use strategy module with performance tracking
const { findMarketsByTimeframe, getMarketData } = require('./src/polymarket/market_monitor');
const { getLiveOddsFromTokenIds } = require('./src/polymarket/odds');
const { scrapePriceToBeat } = require('./src/polymarket/web_scraper');
const { formatTime } = require('./src/utils/time');
const { getMaxPositionsPerMarket, getBetSize, hasReachedStopLoss, hasReachedTakeProfit } = require('./src/bot/trading_rules');
const { clearEdgeHistory } = require('./src/model/edge');
const positionTracker = require('./src/bot/position_tracker');
const tradingBot = require('./src/bot/trading_bot');
const { updateConfig } = require('./src/utils/config');

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  magenta: '\x1b[35m'
};

let currentMarket = null;
let updateInterval = null;
let selectedTimeframe = null;
let isRunning = false;
let tradingEnabled = false; // Trading mode: true = execute trades, false = analysis only
let lastTradeTime = 0;
const TRADE_COOLDOWN_MS = 10000; // 10 seconds between trades
let recentExecutedTrades = []; // Track recent executed trades for display
const MAX_RECENT_TRADES = 5; // Show last 5 executed trades
let lastRedemptionCheck = 0;
const REDEMPTION_CHECK_INTERVAL_MS = 60000; // Check for redemptions every 60 seconds

/**
 * Prompt user to enable/disable trading
 */
function promptTradingMode() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  return new Promise((resolve) => {
    console.log(`\n${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}  Trading Mode${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);
    console.log('1. Analysis Only (No trades - Paper trading mode)');
    console.log('2. Analysis + Trading (Execute trades)\n');
    console.log(`${colors.yellow}⚠️  WARNING: Option 2 will execute real trades with real money!${colors.reset}\n`);

    rl.question('Select mode (1-2): ', (answer) => {
      rl.close();
      const enabled = answer === '2';
      if (enabled) {
        console.log(`${colors.green}✓ Trading ENABLED - Real trades will be executed${colors.reset}`);
      } else {
        console.log(`${colors.yellow}✓ Trading DISABLED - Analysis only mode (Paper trading)${colors.reset}`);
      }
      resolve(enabled);
    });
  });
}

/**
 * Prompt user to select timeframe
 */
function promptTimeframe() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  return new Promise((resolve) => {
    console.log(`\n${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}  Select Market Timeframe${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);
    console.log('1. 15m');
    console.log('2. 1h');
    console.log('3. 4h');
    console.log('4. Daily');
    console.log('5. Weekly');
    console.log('6. Monthly\n');

    rl.question('Enter timeframe (1-6): ', (answer) => {
      rl.close();
      const timeframes = {
        '1': '15m',
        '2': '1h',
        '3': '4h',
        '4': 'daily',
        '5': 'weekly',
        '6': 'monthly'
      };
      resolve(timeframes[answer] || '15m');
    });
  });
}

/**
 * Check if market has expired
 */
function isMarketExpired(market) {
  if (!market || !market.endDate) {
    return false;
  }

  const endTime = new Date(market.endDate).getTime();
  const now = Date.now();
  
  return endTime <= now;
}

/**
 * Find latest market for selected timeframe
 */
async function findLatestMarketForTimeframe(timeframe, excludeMarketId = null) {
  try {
    const markets = await findMarketsByTimeframe(timeframe);
    
    if (!markets || markets.length === 0) {
      console.log(`${colors.red}✗ No ${timeframe} markets found${colors.reset}`);
      return null;
    }
    
    let availableMarkets = markets;
    if (excludeMarketId) {
      availableMarkets = markets.filter(m => {
        const marketId = m.id || m.conditionId || m.condition_id;
        return marketId !== excludeMarketId;
      });
    }
    
    if (availableMarkets.length === 0) {
      console.log(`${colors.yellow}⚠ No other ${timeframe} markets available${colors.reset}`);
      return null;
    }
    
    const latestMarket = availableMarkets[0];
    console.log(`${colors.green}✓ Found latest ${timeframe} market: ${latestMarket.question || latestMarket.slug}${colors.reset}`);
    
    const marketData = await getMarketData(latestMarket);
    if (!marketData) {
      console.log(`${colors.yellow}⚠ Could not fetch comprehensive market data${colors.reset}`);
      return {
        ...latestMarket,
        marketId: latestMarket.id || latestMarket.conditionId || latestMarket.condition_id
      };
    }
    
    // Get price to beat (opening price)
    let openingPrice = null;
    let strikePrice = marketData.strikePrice;
    
    if (marketData.slug) {
      const isBTCMarket = marketData.slug.includes('btc-updown-') || 
                          marketData.slug.includes('bitcoin-up-or-down') ||
                          marketData.slug.includes('btc-') ||
                          (marketData.question && marketData.question.toLowerCase().includes('bitcoin'));
      
      if (isBTCMarket) {
        try {
          const webScrapedPrice = await scrapePriceToBeat(marketData.slug);
          if (webScrapedPrice) {
            openingPrice = webScrapedPrice;
            strikePrice = webScrapedPrice;
          }
        } catch (error) {
          // Silently fail
        }
      }
    }
    
    // Get fresh odds
    let freshOdds = null;
    if (marketData.upTokenId && marketData.downTokenId) {
      try {
        const hasActualTokenIds = marketData.upTokenId.toString().length > 10 && 
                                  marketData.downTokenId.toString().length > 10;
        
        if (hasActualTokenIds) {
          freshOdds = await getLiveOddsFromTokenIds(marketData.upTokenId, marketData.downTokenId);
        }
      } catch (error) {
        // Silently fail
      }
    }
    
    const oddsUp = freshOdds?.odds?.up ?? marketData.odds?.up ?? null;
    const oddsDown = freshOdds?.odds?.down ?? marketData.odds?.down ?? null;
    
    return {
      ...latestMarket,
      ...marketData,
      strikePrice: strikePrice,
      openingPrice: openingPrice ? {
        openPrice: openingPrice,
        openTime: new Date(marketData.startDate),
        source: 'Chainlink (scraped from Polymarket)',
        method: 'web_scraping'
      } : null,
      oddsUp: oddsUp,
      pmUp: oddsUp,
      oddsDown: oddsDown,
      bestBidAskUp: freshOdds?.bestBidAsk?.up ?? marketData.bestBidAsk?.up ?? null,
      bestBidAskDown: freshOdds?.bestBidAsk?.down ?? marketData.bestBidAsk?.down ?? null,
      orderbooks: freshOdds?.orderbooks ?? marketData.orderbooks ?? null,
      marketId: marketData.marketId || latestMarket.id || latestMarket.conditionId || latestMarket.condition_id
    };
  } catch (error) {
    console.error(`${colors.red}Error finding ${timeframe} market:${colors.reset}`, error.message);
    return null;
  }
}

/**
 * Switch to next market when current market expires
 */
async function switchToNextMarket() {
  if (!selectedTimeframe) {
    return false;
  }
  
  try {
    const currentMarketId = currentMarket?.marketId || currentMarket?.id || currentMarket?.conditionId || currentMarket?.condition_id;
    
    console.log(`\n${colors.bright}${colors.yellow}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bright}${colors.yellow}  Market Expired - Switching to Next Market${colors.reset}`);
    console.log(`${colors.bright}${colors.yellow}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);
    
    const nextMarket = await findLatestMarketForTimeframe(selectedTimeframe, currentMarketId);
    
    if (nextMarket) {
      const oldMarketId = currentMarket?.marketId || currentMarket?.id;
      
      // Clear positions for old market
      if (oldMarketId) {
        positionTracker.clearMarket(oldMarketId);
      }
      
      currentMarket = nextMarket;
      clearEdgeHistory();
      
      console.log(`${colors.green}✓ Switched to next market${colors.reset}\n`);
      return true;
    }
    
    return false;
  } catch (error) {
    console.error(`${colors.red}Error switching market:${colors.reset}`, error.message);
    return false;
  }
}

/**
 * Evaluate exit opportunities for existing positions
 */
function evaluateExitOpportunities(positions, edge, market) {
  const exitRecommendations = [];
  
  if (!positions || (!positions.up?.length && !positions.down?.length)) {
    return exitRecommendations;
  }
  
  // Evaluate UP positions
  if (positions.up && positions.up.length > 0) {
    const bestBidAsk = market.bestBidAskUp || market.bestBidAsk?.up;
    
    positions.up.forEach((position) => {
      const recommendations = [];
      
      // Check stop loss / take profit
      if (bestBidAsk && bestBidAsk.bid !== null) {
        const currentValue = bestBidAsk.bid * position.positionSize;
        const initialValue = position.entryPrice * position.positionSize;
        
        if (hasReachedStopLoss(initialValue, currentValue)) {
          recommendations.push({
            type: 'STOP_LOSS',
            priority: 'HIGH',
            reason: `Stop loss triggered`,
            positionId: position.id,
            direction: 'UP'
          });
        } else if (hasReachedTakeProfit(initialValue, currentValue)) {
          recommendations.push({
            type: 'TAKE_PROFIT',
            priority: 'HIGH',
            reason: `Take profit triggered`,
            positionId: position.id,
            direction: 'UP'
          });
        }
      }
      
      // Check edge flip
      if (edge.edgeDown > 0.05 && edge.action === 'BUY_DOWN') {
        recommendations.push({
          type: 'EDGE_FLIP',
          priority: 'MEDIUM',
          reason: `Edge flipped: Market now favors DOWN`,
          positionId: position.id,
          direction: 'UP'
        });
      }
      
      // Check orderbook consolidation exit signal
      if (edge.exitRecommendations?.up?.shouldExit && edge.exitRecommendations.up.strength > 0.5) {
        recommendations.push({
          type: 'ORDERBOOK_CONSOLIDATION',
          priority: 'HIGH',
          reason: edge.exitRecommendations.up.reason,
          positionId: position.id,
          direction: 'UP'
        });
      }
      
      // Check market closing
      let timeRemainingPercent = null;
      if (market.endDate && market.startDate) {
        const endTime = new Date(market.endDate).getTime();
        const startTime = new Date(market.startDate).getTime();
        const now = Date.now();
        const remaining = endTime - now;
        const duration = endTime - startTime;
        if (duration > 0) {
          timeRemainingPercent = remaining / duration;
        }
      }
      const pmUp = market.oddsUp ?? market.pmUp ?? 0.5;
      
      if (timeRemainingPercent && timeRemainingPercent < 0.05 && pmUp < 0.1) {
        recommendations.push({
          type: 'MARKET_CLOSING',
          priority: 'HIGH',
          reason: `Market closing: UP odds at ${(pmUp * 100).toFixed(1)}%`,
          positionId: position.id,
          direction: 'UP'
        });
      }
      
      if (recommendations.length > 0) {
        exitRecommendations.push(...recommendations);
      }
    });
  }
  
  // Evaluate DOWN positions
  if (positions.down && positions.down.length > 0) {
    const bestBidAsk = market.bestBidAskDown || market.bestBidAsk?.down;
    
    positions.down.forEach((position) => {
      const recommendations = [];
      
      // Check stop loss / take profit
      if (bestBidAsk && bestBidAsk.bid !== null) {
        const currentValue = bestBidAsk.bid * position.positionSize;
        const initialValue = position.entryPrice * position.positionSize;
        
        if (hasReachedStopLoss(initialValue, currentValue)) {
          recommendations.push({
            type: 'STOP_LOSS',
            priority: 'HIGH',
            reason: `Stop loss triggered`,
            positionId: position.id,
            direction: 'DOWN'
          });
        } else if (hasReachedTakeProfit(initialValue, currentValue)) {
          recommendations.push({
            type: 'TAKE_PROFIT',
            priority: 'HIGH',
            reason: `Take profit triggered`,
            positionId: position.id,
            direction: 'DOWN'
          });
        }
      }
      
      // Check edge flip
      if (edge.edgeUp > 0.05 && edge.action === 'BUY_UP') {
        recommendations.push({
          type: 'EDGE_FLIP',
          priority: 'MEDIUM',
          reason: `Edge flipped: Market now favors UP`,
          positionId: position.id,
          direction: 'DOWN'
        });
      }
      
      // Check orderbook consolidation exit signal
      if (edge.exitRecommendations?.down?.shouldExit && edge.exitRecommendations.down.strength > 0.5) {
        recommendations.push({
          type: 'ORDERBOOK_CONSOLIDATION',
          priority: 'HIGH',
          reason: edge.exitRecommendations.down.reason,
          positionId: position.id,
          direction: 'DOWN'
        });
      }
      
      // Check market closing
      let timeRemainingPercent = null;
      if (market.endDate && market.startDate) {
        const endTime = new Date(market.endDate).getTime();
        const startTime = new Date(market.startDate).getTime();
        const now = Date.now();
        const remaining = endTime - now;
        const duration = endTime - startTime;
        if (duration > 0) {
          timeRemainingPercent = remaining / duration;
        }
      }
      const pmUp = market.oddsUp ?? market.pmUp ?? 0.5;
      
      if (timeRemainingPercent && timeRemainingPercent < 0.05 && pmUp > 0.9) {
        recommendations.push({
          type: 'MARKET_CLOSING',
          priority: 'HIGH',
          reason: `Market closing: UP odds at ${(pmUp * 100).toFixed(1)}%`,
          positionId: position.id,
          direction: 'DOWN'
        });
      }
      
      if (recommendations.length > 0) {
        exitRecommendations.push(...recommendations);
      }
    });
  }
  
  return exitRecommendations;
}

/**
 * Execute exit recommendations
 */
async function executeExits(exitRecommendations, market) {
  if (!exitRecommendations || exitRecommendations.length === 0) {
    return [];
  }
  
  // Sort by priority (HIGH first)
  const priorityOrder = { 'HIGH': 3, 'MEDIUM': 2, 'LOW': 1 };
  exitRecommendations.sort((a, b) => priorityOrder[b.priority] - priorityOrder[a.priority]);
  
  const executed = [];
  
  for (const rec of exitRecommendations) {
    // Only execute HIGH priority exits automatically
    // MEDIUM and LOW can be reviewed manually
    if (rec.priority === 'HIGH') {
      try {
        console.log(`\n${colors.yellow}Executing exit: ${rec.direction} position (${rec.type})${colors.reset}`);
        const result = await tradingBot.closePosition(
          market.marketId || market.id,
          rec.direction,
          rec.positionId,
          market
        );
        
        if (result && result.success) {
          console.log(`${colors.green}✓ Position closed successfully${colors.reset}`);
          console.log(`  Order ID: ${result.orderId}`);
          console.log(`  PnL: $${result.pnl.toFixed(2)} (${result.pnlPercent.toFixed(2)}%)`);
          executed.push(result);
        } else {
          console.log(`${colors.red}✗ Failed to close position${colors.reset}`);
        }
      } catch (error) {
        console.log(`${colors.red}✗ Error closing position: ${error.message}${colors.reset}`);
      }
    }
  }
  
  return executed;
}

/**
 * Execute entry trade if signal is strong enough
 */
async function executeEntry(edge, market) {
  // Check cooldown
  const now = Date.now();
  if (now - lastTradeTime < TRADE_COOLDOWN_MS) {
    return null;
  }
  
  // Only execute if action is BUY_UP or BUY_DOWN and signal is stable
  if (edge.action !== 'BUY_UP' && edge.action !== 'BUY_DOWN') {
    return null;
  }
  
  // Check if signal is stable (confirmed)
  if (!edge.stable) {
    return null; // Wait for stable signal
  }
  
  // Check minimum edge threshold
  const minEdge = 0.05; // 5% minimum edge
  const edgeValue = edge.action === 'BUY_UP' ? edge.edgeUp : edge.edgeDown;
  if (edgeValue < minEdge) {
    return null;
  }
  
  // Create signal object for trading bot
  const signal = {
    action: edge.action,
    reason: edge.reason,
    edge: {
      edgeUp: edge.edgeUp,
      edgeDown: edge.edgeDown
    }
  };
  
  try {
    console.log(`\n${colors.yellow}Executing entry: ${edge.action}${colors.reset}`);
    console.log(`  Reason: ${edge.reason}`);
    console.log(`  Edge: ${(edgeValue * 100).toFixed(1)}%`);
    
    const result = await tradingBot.executeTrade(signal, market);
    
    if (result && result.success) {
      console.log(`${colors.green}✓ Trade executed successfully${colors.reset}`);
      console.log(`  Order ID: ${result.orderId}`);
      console.log(`  Position Size: ${result.position.positionSize.toFixed(6)}`);
      console.log(`  Entry Price: ${result.position.entryPrice.toFixed(6)}`);
      console.log(`  Bet Size: $${result.position.betSizeUSD}`);
      lastTradeTime = now;
      return result;
    } else {
      console.log(`${colors.yellow}⚠ Trade not executed (blocked or failed)${colors.reset}`);
      return null;
    }
  } catch (error) {
    console.log(`${colors.red}✗ Error executing trade: ${error.message}${colors.reset}`);
    return null;
  }
}

/**
 * Update Polymarket odds
 */
async function updatePolymarketOdds() {
  try {
    if (!currentMarket || !selectedTimeframe) {
      return;
    }

    if (isMarketExpired(currentMarket)) {
      await switchToNextMarket();
      return;
    }

    const marketData = await getMarketData(currentMarket);
    if (!marketData) {
      return;
    }

    // Get price to beat
    let openingPrice = currentMarket?.openingPrice?.openPrice || null;
    let strikePrice = currentMarket?.strikePrice || marketData.strikePrice;
    
    if (!openingPrice && marketData.slug) {
      const isBTCMarket = marketData.slug.includes('btc-updown-') || 
                          marketData.slug.includes('bitcoin-up-or-down') ||
                          marketData.slug.includes('btc-') ||
                          (marketData.question && marketData.question.toLowerCase().includes('bitcoin'));
      
      if (isBTCMarket) {
        try {
          const webScrapedPrice = await scrapePriceToBeat(marketData.slug);
          if (webScrapedPrice) {
            openingPrice = webScrapedPrice;
            strikePrice = webScrapedPrice;
          }
        } catch (error) {
          // Silently fail
        }
      }
    }

    // Get fresh odds
    let freshOdds = null;
    if (marketData.upTokenId && marketData.downTokenId) {
      try {
        const hasActualTokenIds = marketData.upTokenId.toString().length > 10 && 
                                  marketData.downTokenId.toString().length > 10;
        
        if (hasActualTokenIds) {
          freshOdds = await getLiveOddsFromTokenIds(marketData.upTokenId, marketData.downTokenId);
        }
      } catch (error) {
        // Silently fail
      }
    }

    const oddsUp = freshOdds?.odds?.up ?? marketData.odds?.up ?? currentMarket.oddsUp;
    const oddsDown = freshOdds?.odds?.down ?? marketData.odds?.down ?? currentMarket.oddsDown;
    
    if (oddsUp !== null && oddsUp !== undefined) {
      currentMarket.oddsUp = oddsUp;
      currentMarket.pmUp = oddsUp;
      currentMarket.oddsDown = oddsDown;
      currentMarket.bestBidAskUp = freshOdds?.bestBidAsk?.up ?? marketData.bestBidAsk?.up ?? currentMarket.bestBidAskUp;
      currentMarket.bestBidAskDown = freshOdds?.bestBidAsk?.down ?? marketData.bestBidAsk?.down ?? currentMarket.bestBidAskDown;
      currentMarket.orderbooks = freshOdds?.orderbooks ?? marketData.orderbooks ?? currentMarket.orderbooks;
      
      currentMarket.endDate = marketData.endDate || currentMarket.endDate;
      currentMarket.timeRemaining = marketData.timeRemaining || currentMarket.timeRemaining;
      currentMarket.upTokenId = marketData.upTokenId || currentMarket.upTokenId;
      currentMarket.downTokenId = marketData.downTokenId || currentMarket.downTokenId;
      
      if (openingPrice) {
        currentMarket.openingPrice = {
          openPrice: openingPrice,
          openTime: new Date(marketData.startDate || currentMarket.startDate),
          source: 'Chainlink (scraped from Polymarket)',
          method: 'web_scraping'
        };
        currentMarket.strikePrice = openingPrice;
      } else if (marketData.strikePrice && !currentMarket.strikePrice) {
        currentMarket.strikePrice = marketData.strikePrice;
      }
    }
  } catch (error) {
    console.error(`[Bot] Error updating odds:`, error.message);
  }
}

/**
 * Main trading loop
 */
async function tradingLoop() {
  if (!isRunning) return;
  
  try {
    // Check market expiration
    if (isMarketExpired(currentMarket)) {
      // Market expired - try to redeem any tokens we have
      if (tradingEnabled && currentMarket?.slug) {
        console.log(`\n${colors.cyan}🔔 Market expired - checking for tokens to redeem...${colors.reset}`);
        try {
          const redemptionResult = await tradingBot.redeemMarket(currentMarket.slug);
          if (redemptionResult && redemptionResult.status === 'redeemed') {
            console.log(`${colors.green}✅ Successfully redeemed $${redemptionResult.usdcReceived?.toFixed(2) || '?'} USDC.e${colors.reset}`);
          } else if (redemptionResult && redemptionResult.status === 'not_settled') {
            console.log(`${colors.yellow}⏳ Market not yet settled - will retry later${colors.reset}`);
          } else if (redemptionResult && redemptionResult.status === 'losing_position') {
            console.log(`${colors.red}❌ Position lost - ${redemptionResult.winningOutcome} won${colors.reset}`);
          }
        } catch (err) {
          console.log(`${colors.yellow}⚠️  Could not check redemption: ${err.message}${colors.reset}`);
        }
      }
      await switchToNextMarket();
      return;
    }
    
    // Periodic check for redemptions from other tracked markets (every 60 seconds)
    const now = Date.now();
    if (tradingEnabled && now - lastRedemptionCheck > REDEMPTION_CHECK_INTERVAL_MS) {
      lastRedemptionCheck = now;
      // Check silently in background - don't block the main loop
      tradingBot.checkAndRedeemExpiredMarkets().catch(err => {
        // Silent error - don't spam console
      });
    }
    
    // Update market odds
    await updatePolymarketOdds();
    
    // Get current price
    const currentPrice = state.getCurrentPrice();
    if (!currentPrice) {
      return;
    }
    
    // Get strike price
    const strikePrice = currentMarket?.openingPrice?.openPrice || currentMarket?.strikePrice;
    
    // Generate prediction
    const prediction = predict(strikePrice);
    if (!prediction || !prediction.pUp) {
      return;
    }
    
    const pUp = prediction.pUp;
    const pmUp = currentMarket?.oddsUp ?? currentMarket?.pmUp ?? null;
    if (pmUp === null) {
      return;
    }
    
    // Calculate edge
    const marketId = currentMarket?.marketId || currentMarket?.id;
    
    let timeRemainingMs = null;
    let marketDurationMs = null;
    if (currentMarket?.endDate && currentMarket?.startDate) {
      const endTime = new Date(currentMarket.endDate).getTime();
      const startTime = new Date(currentMarket.startDate).getTime();
      const now = Date.now();
      timeRemainingMs = endTime - now;
      marketDurationMs = endTime - startTime;
    } else if (currentMarket?.endDate) {
      const endTime = new Date(currentMarket.endDate).getTime();
      const now = Date.now();
      timeRemainingMs = endTime - now;
      const timeframeDurations = {
        '15m': 15 * 60 * 1000,
        '1h': 60 * 60 * 1000,
        '4h': 4 * 60 * 60 * 1000,
        'daily': 24 * 60 * 60 * 1000,
        'weekly': 7 * 24 * 60 * 60 * 1000
      };
      marketDurationMs = timeframeDurations[selectedTimeframe] || 15 * 60 * 1000;
    }
    
    const orderbookUp = currentMarket?.orderbooks?.up || null;
    const orderbookDown = currentMarket?.orderbooks?.down || null;
    
    // Use new strategy module with performance tracking
    const signal = processEdge(prediction, pmUp, {
      marketId,
      marketSlug: currentMarket?.slug || null,
      marketTimeframe: selectedTimeframe || null,
      currentPrice,
      strikePrice,
      timeRemainingMs,
      marketDurationMs,
      orderbookUp,
      orderbookDown
    });
    
    const edge = signal.edge; // Get edge from signal (contains all edge calculation data)
    
    // Get current positions
    const positions = positionTracker.getAllPositions(marketId);
    
    // 1. FIRST: Handle existing recommendations (HOLD/EXIT)
    // Process exits from existing recommendations (only if trading enabled)
    if (tradingEnabled) {
      for (const eval of signal.existingRecommendations) {
        if (eval.shouldExit && eval.action === 'EXIT') {
          // Execute exit
          const pos = positions[eval.recommendation.direction.toLowerCase()] || [];
          if (pos.length > 0) {
            // Find matching position and exit
            const matchingPos = pos.find(p => p.signal?.action === eval.recommendation.direction);
            if (matchingPos) {
              await tradingBot.closePosition(marketId, eval.recommendation.direction, matchingPos.id, currentMarket);
            }
          }
        }
      }
      
      // 2. THEN: Check for new entry opportunities (only if trading enabled)
      if (signal.newRecommendations.length > 0) {
        for (const newRec of signal.newRecommendations) {
          if (edge.action === 'BUY_UP' || edge.action === 'BUY_DOWN') {
            const tradeResult = await tradingBot.executeTrade({
              action: edge.action,
              edge: edge.edgeUp || edge.edgeDown,
              reason: edge.reason
            }, currentMarket);
            
            // Track executed trades
            if (tradeResult && tradeResult.success) {
              // Only track if we have an order ID (otherwise order may not have been placed)
              if (tradeResult.orderId) {
                recentExecutedTrades.unshift({
                  timestamp: Date.now(),
                  direction: tradeResult.position.direction,
                  orderId: tradeResult.orderId,
                  txHash: tradeResult.txHash,
                  entryPrice: tradeResult.position.entryPrice,
                  positionSize: tradeResult.position.positionSize,
                  betSizeUSD: tradeResult.position.betSizeUSD,
                  polymarketLink: tradeResult.polymarketLink,
                  polygonExplorerLink: tradeResult.polygonExplorerLink,
                  marketSlug: currentMarket?.slug
                });
              } else {
                console.log(`\n${colors.red}⚠️  WARNING: Trade executed but no Order ID found. Order may not have been placed on-chain.${colors.reset}`);
                console.log(`${colors.red}   Please check your PolyMarket account to verify.${colors.reset}\n`);
              }
              
              // Keep only recent trades
              if (recentExecutedTrades.length > MAX_RECENT_TRADES) {
                recentExecutedTrades.pop();
              }
            }
          }
        }
      }
    } else {
      // Trading disabled - just log what would have been traded
      if (signal.newRecommendations.length > 0) {
        console.log(`${colors.yellow}[ANALYSIS MODE] Would have executed ${signal.newRecommendations.length} trade(s)${colors.reset}`);
      }
    }
    
    // Display status with performance tracking
    displayStatus(edge, positions, signal.existingRecommendations, signal);
    
  } catch (error) {
    console.error(`${colors.red}Error in trading loop:${colors.reset}`, error.message);
  }
}

/**
 * Display current status
 */
function displayStatus(edge, positions, exitRecommendations, signal = null) {
  console.clear();
  
  const currentPrice = state.getCurrentPrice();
  const strikePrice = currentMarket?.openingPrice?.openPrice || currentMarket?.strikePrice;
  const pmUp = currentMarket?.oddsUp ?? currentMarket?.pmUp ?? 0.5;
  const pUp = edge.pUp || 0.5;
  
  // Header
  console.log(`${colors.bright}${colors.cyan}╔═══════════════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}                    ${colors.bright}🤖 TEST RUN BOT${colors.reset}                    ${colors.bright}${colors.cyan}║${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  
  // Market info
  const marketName = (currentMarket?.question || currentMarket?.slug || 'N/A').substring(0, 60);
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}Market:${colors.reset} ${marketName} (${selectedTimeframe || 'N/A'})  ${colors.bright}${colors.cyan}║${colors.reset}`);
  
  // Price info
  const priceDiff = currentPrice && strikePrice ? currentPrice - strikePrice : null;
  const priceDiffStr = priceDiff !== null 
    ? `${priceDiff >= 0 ? '+' : ''}$${Math.abs(priceDiff).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : 'N/A';
  const priceDiffColor = priceDiff !== null ? (priceDiff >= 0 ? colors.green : colors.red) : colors.reset;
  
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}Price:${colors.reset} $${currentPrice?.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) || 'N/A'}  │  ${colors.bright}Strike:${colors.reset} $${strikePrice?.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) || 'N/A'}  │  ${colors.bright}Diff:${colors.reset} ${priceDiffColor}${priceDiffStr}${colors.reset}  ${colors.bright}${colors.cyan}║${colors.reset}`);
  
  // Time remaining
  const timeRemainingStr = currentMarket?.timeRemaining?.formatted || 
    (currentMarket?.endDate ? (() => {
      const endDate = new Date(currentMarket.endDate);
      const now = Date.now();
      const remaining = endDate.getTime() - now;
      if (remaining > 0) {
        const hours = Math.floor(remaining / (1000 * 60 * 60));
        const minutes = Math.floor((remaining % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((remaining % (1000 * 60)) / 1000);
        return `${hours}h ${minutes}m ${seconds}s`;
      }
      return 'EXPIRED';
    })() : 'N/A');
  
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}Time Remaining:${colors.reset} ${timeRemainingStr}  ${colors.bright}${colors.cyan}║${colors.reset}`);
  
  // Model vs Market
  const modelUpPercent = (pUp * 100).toFixed(1);
  const marketUpPercent = (pmUp * 100).toFixed(1);
  const diff = pUp - pmUp;
  const diffColor = Math.abs(diff) < 0.02 ? colors.yellow : diff > 0 ? colors.green : colors.red;
  const diffPercent = (Math.abs(diff) * 100).toFixed(1);
  
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}Model:${colors.reset} ${colors.green}${modelUpPercent}% UP${colors.reset}  │  ${colors.bright}Market:${colors.reset} ${colors.cyan}${marketUpPercent}% UP${colors.reset}  │  ${colors.bright}Edge:${colors.reset} ${diffColor}${diff > 0 ? '+' : ''}${diffPercent}%${colors.reset}  ${colors.bright}${colors.cyan}║${colors.reset}`);
  
  // Positions
  const upCount = positions.up?.length || 0;
  const downCount = positions.down?.length || 0;
  const maxPositions = getMaxPositionsPerMarket();
  
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}Positions:${colors.reset} UP ${colors.green}${upCount}${colors.reset}/${maxPositions}  │  DOWN ${colors.red}${downCount}${colors.reset}/${maxPositions}  ${colors.bright}${colors.cyan}║${colors.reset}`);
  
  console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  
  // Current Positions Details
  if (upCount > 0 || downCount > 0) {
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}📋 OPEN POSITIONS:${colors.reset} ${' '.repeat(50)} ${colors.bright}${colors.cyan}║${colors.reset}`);
    
    const bestBidAskUp = currentMarket?.bestBidAskUp || currentMarket?.bestBidAsk?.up;
    const bestBidAskDown = currentMarket?.bestBidAskDown || currentMarket?.bestBidAsk?.down;
    
    if (positions.up && positions.up.length > 0) {
      positions.up.forEach((pos, idx) => {
        const bestBid = bestBidAskUp?.bid || null;
        let pnlStr = 'N/A';
        let pnlColor = colors.reset;
        
        if (bestBid !== null) {
          const currentValue = bestBid * pos.positionSize;
          const initialValue = pos.entryPrice * pos.positionSize;
          const pnl = currentValue - initialValue;
          const pnlPercent = ((bestBid - pos.entryPrice) / pos.entryPrice) * 100;
          pnlStr = `${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)} (${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(2)}%)`;
          pnlColor = pnl >= 0 ? colors.green : colors.red;
        }
        
        const orderIdDisplay = pos.orderId ? ` | Order: ${pos.orderId.substring(0, 8)}...` : '';
        const txHashDisplay = pos.txHash ? ` | TX: ${pos.txHash.substring(0, 10)}...` : '';
        
        console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${idx + 1}. ${colors.green}UP${colors.reset} | Entry: ${pos.entryPrice.toFixed(4)} | PnL: ${pnlColor}${pnlStr}${colors.reset}${orderIdDisplay}${txHashDisplay}  ${colors.bright}${colors.cyan}║${colors.reset}`);
        
        // Show transaction links if available
        if (pos.polygonExplorerLink || pos.polymarketLink) {
          const links = [];
          if (pos.polymarketLink) links.push(`PolyMarket: ${pos.polymarketLink}`);
          if (pos.polygonExplorerLink) links.push(`Explorer: ${pos.polygonExplorerLink}`);
          if (links.length > 0) {
            links.forEach(link => {
              const linkText = link.length > 70 ? link.substring(0, 67) + '...' : link;
              const padding = ' '.repeat(Math.max(0, 70 - linkText.length));
              console.log(`${colors.bright}${colors.cyan}║${colors.reset}     ${colors.cyan}🔗 ${linkText}${padding}${colors.reset}${colors.bright}${colors.cyan}║${colors.reset}`);
            });
          }
        }
      });
    }
    
    if (positions.down && positions.down.length > 0) {
      positions.down.forEach((pos, idx) => {
        const bestBid = bestBidAskDown?.bid || null;
        let pnlStr = 'N/A';
        let pnlColor = colors.reset;
        
        if (bestBid !== null) {
          const currentValue = bestBid * pos.positionSize;
          const initialValue = pos.entryPrice * pos.positionSize;
          const pnl = currentValue - initialValue;
          const pnlPercent = ((bestBid - pos.entryPrice) / pos.entryPrice) * 100;
          pnlStr = `${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)} (${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(2)}%)`;
          pnlColor = pnl >= 0 ? colors.green : colors.red;
        }
        
        const orderIdDisplay = pos.orderId ? ` | Order: ${pos.orderId.substring(0, 8)}...` : '';
        const txHashDisplay = pos.txHash ? ` | TX: ${pos.txHash.substring(0, 10)}...` : '';
        
        console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${idx + 1}. ${colors.red}DOWN${colors.reset} | Entry: ${pos.entryPrice.toFixed(4)} | PnL: ${pnlColor}${pnlStr}${colors.reset}${orderIdDisplay}${txHashDisplay}  ${colors.bright}${colors.cyan}║${colors.reset}`);
        
        // Show transaction links if available
        if (pos.polygonExplorerLink || pos.polymarketLink) {
          const links = [];
          if (pos.polymarketLink) links.push(`PolyMarket: ${pos.polymarketLink}`);
          if (pos.polygonExplorerLink) links.push(`Explorer: ${pos.polygonExplorerLink}`);
          if (links.length > 0) {
            links.forEach(link => {
              const linkText = link.length > 70 ? link.substring(0, 67) + '...' : link;
              const padding = ' '.repeat(Math.max(0, 70 - linkText.length));
              console.log(`${colors.bright}${colors.cyan}║${colors.reset}     ${colors.cyan}🔗 ${linkText}${padding}${colors.reset}${colors.bright}${colors.cyan}║${colors.reset}`);
            });
          }
        }
      });
    }
    
    console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  }
  
  // Exit Recommendations
  if (exitRecommendations.length > 0) {
    const priorityOrder = { 'HIGH': 3, 'MEDIUM': 2, 'LOW': 1 };
    exitRecommendations.sort((a, b) => priorityOrder[b.priority] - priorityOrder[a.priority]);
    
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}🔴 EXIT RECOMMENDATIONS:${colors.reset} ${' '.repeat(45)} ${colors.bright}${colors.cyan}║${colors.reset}`);
    
    exitRecommendations.forEach((rec) => {
      const priorityColor = rec.priority === 'HIGH' ? colors.red : rec.priority === 'MEDIUM' ? colors.yellow : colors.cyan;
      const typeIcon = rec.type === 'STOP_LOSS' ? '🛑' : rec.type === 'TAKE_PROFIT' ? '💰' : rec.type === 'EDGE_FLIP' ? '🔄' : rec.type === 'ORDERBOOK_CONSOLIDATION' ? '📊' : '⏰';
      
      console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${typeIcon} ${priorityColor}[${rec.priority}]${colors.reset} ${rec.direction} Position - ${rec.reason.substring(0, 50)}  ${colors.bright}${colors.cyan}║${colors.reset}`);
    });
    
    console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  }
  
  // Action Recommendation
  let actionColor = colors.yellow;
  let actionIcon = '⏸';
  if (edge.action === 'BUY_UP') {
    actionColor = colors.green;
    actionIcon = '🟢';
  } else if (edge.action === 'BUY_DOWN') {
    actionColor = colors.green;
    actionIcon = '🔴';
  }
  
  const actionText = edge.action === 'BUY_UP' ? 'BUY UP' : edge.action === 'BUY_DOWN' ? 'BUY DOWN' : 'NO TRADE';
  const stabilityText = edge.stable ? '(STABLE)' : '(WAITING FOR CONFIRMATION)';
  
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}${actionIcon} ACTION:${colors.reset} ${actionColor}${colors.bright}${actionText}${colors.reset} ${stabilityText}  ${colors.bright}${colors.cyan}║${colors.reset}`);
  
  const reasonLines = edge.reason.match(/.{1,65}/g) || [edge.reason];
  reasonLines.forEach((line) => {
    const padding = ' '.repeat(65 - line.length);
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.yellow}${line}${padding}${colors.reset}${colors.bright}${colors.cyan}║${colors.reset}`);
  });
  
  console.log(`${colors.bright}${colors.cyan}╚═══════════════════════════════════════════════════════════════════════╝${colors.reset}\n`);
  
  // Recent Executed Trades Section
  if (recentExecutedTrades.length > 0) {
    console.log(`${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bright}${colors.green}  ✅ RECENTLY EXECUTED TRADES${colors.reset}`);
    console.log(`${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    
    recentExecutedTrades.forEach((trade, idx) => {
      const timeAgo = Math.floor((Date.now() - trade.timestamp) / 1000);
      const timeAgoStr = timeAgo < 60 ? `${timeAgo}s ago` : `${Math.floor(timeAgo / 60)}m ${timeAgo % 60}s ago`;
      const directionColor = trade.direction === 'UP' ? colors.green : colors.red;
      
      console.log(`\n${colors.bright}${idx + 1}. ${directionColor}${trade.direction}${colors.reset} Trade ${colors.cyan}(${timeAgoStr})${colors.reset}`);
      console.log(`   Order ID: ${colors.cyan}${trade.orderId}${colors.reset}`);
      if (trade.txHash) {
        console.log(`   TX Hash: ${colors.cyan}${trade.txHash}${colors.reset}`);
      }
      console.log(`   Entry: ${(trade.entryPrice * 100).toFixed(2)}% | Size: ${trade.positionSize.toFixed(6)} | Bet: $${trade.betSizeUSD.toFixed(2)}`);
      
      if (trade.polymarketLink) {
        console.log(`   ${colors.cyan}🔗 PolyMarket:${colors.reset} ${trade.polymarketLink}`);
      }
      if (trade.polygonExplorerLink) {
        console.log(`   ${colors.cyan}🔗 Polygon Explorer:${colors.reset} ${trade.polygonExplorerLink}`);
      }
    });
    
    console.log(`${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);
  }
  
  // Performance Tracking (NEW)
  if (signal && signal.text) {
    console.log(`${colors.bright}${colors.magenta}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bright}${colors.magenta}  RECOMMENDATIONS & PERFORMANCE TRACKING${colors.reset}`);
    console.log(`${colors.bright}${colors.magenta}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    
    // Display the human-readable text from strategy module
    const lines = signal.text.split('\n');
    lines.forEach(line => {
      if (line.trim()) {
        console.log(`${colors.cyan}${line}${colors.reset}`);
      }
    });
    
    console.log(`${colors.bright}${colors.magenta}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);
  }
  
  // Market URL
  if (currentMarket && currentMarket.slug) {
    const marketUrl = `https://polymarket.com/event/${currentMarket.slug}`;
    console.log(`Market URL: ${colors.cyan}${marketUrl}${colors.reset}`);
  }
  
  console.log(`\n${colors.cyan}Last Updated: ${formatTime(Date.now())} | Updates every 5 seconds${colors.reset}`);
  console.log(`${colors.cyan}Bot Status: ${isRunning ? colors.green + 'RUNNING' : colors.red + 'STOPPED' + colors.reset}${colors.reset}`);
  console.log(`${colors.yellow}Press Ctrl+C to stop${colors.reset}\n`);
}

/**
 * Run the test bot
 */
async function runTestBot() {
  console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}  TEST RUN BOT - Automated Trading${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);

  try {
    // Step 1: Initialize trading bot
    console.log(`${colors.yellow}[1/5] Initializing trading bot...${colors.reset}`);
    await tradingBot.initialize();
    console.log(`${colors.green}✓ Trading bot initialized${colors.reset}\n`);

    // Step 2: Initialize Module 1 (Live BTC Data)
    console.log(`${colors.yellow}[2/5] Initializing Module 1: Fetching historical BTC data...${colors.reset}`);
    await binanceREST.coldStart();
    console.log(`${colors.green}✓ Module 1 initialized${colors.reset}\n`);

    // Step 3: Connect WebSocket
    console.log(`${colors.yellow}[3/6] Connecting to Binance WebSocket...${colors.reset}`);
    binanceWS.connect();
    await new Promise(resolve => setTimeout(resolve, 3000));
    console.log(`${colors.green}✓ WebSocket connected${colors.reset}\n`);

    // Step 4: Select trading mode
    console.log(`${colors.yellow}[4/6] Selecting trading mode...${colors.reset}`);
    tradingEnabled = await promptTradingMode();
    
    // Update config with trading mode (for trading_bot.js to check)
    updateConfig('trading.enabled', tradingEnabled);
    
    console.log(`${colors.green}✓ Trading mode: ${tradingEnabled ? 'ENABLED' : 'DISABLED (Analysis Only)'}${colors.reset}\n`);

    // Step 5: Select timeframe
    console.log(`${colors.yellow}[5/6] Selecting market timeframe...${colors.reset}`);
    selectedTimeframe = await promptTimeframe();
    console.log(`${colors.green}✓ Selected timeframe: ${selectedTimeframe}${colors.reset}\n`);

    // Step 6: Find market
    console.log(`${colors.yellow}[6/6] Finding latest ${selectedTimeframe} market...${colors.reset}`);
    currentMarket = await findLatestMarketForTimeframe(selectedTimeframe);
    
    if (!currentMarket) {
      console.log(`${colors.red}✗ Failed to find market${colors.reset}`);
      process.exit(1);
    }
    
    console.log(`${colors.green}✓ Market found${colors.reset}\n`);

    // Display trading rules
    const rules = tradingBot.getStats().tradingRules;
    console.log(`${colors.bright}${colors.cyan}Trading Rules:${colors.reset}`);
    console.log(`  Bet Size: $${rules.betSize}`);
    console.log(`  Max Positions Per Market: ${rules.maxPositionsPerMarket}`);
    console.log(`  Stop Loss: ${(rules.stopLossThreshold * 100).toFixed(0)}%`);
    console.log(`  Take Profit: ${(rules.takeProfitThreshold * 100).toFixed(0)}%\n`);

    // Display trading mode
    console.log(`${colors.bright}${colors.cyan}Trading Mode:${colors.reset}`);
    if (tradingEnabled) {
      console.log(`  ${colors.red}${colors.bright}⚠️  TRADING ENABLED - Real trades will be executed!${colors.reset}`);
    } else {
      console.log(`  ${colors.yellow}📊 ANALYSIS ONLY - No trades will be executed (Paper trading mode)${colors.reset}`);
    }
    console.log(`  All recommendations will be logged for analysis\n`);

    // Start trading loop
    console.log(`${colors.bright}${colors.green}Starting automated ${tradingEnabled ? 'trading' : 'analysis'} loop...${colors.reset}\n`);
    
    isRunning = true;
    
    // Initial display
    const currentPrice = state.getCurrentPrice();
    const strikePrice = currentMarket?.openingPrice?.openPrice || currentMarket?.strikePrice;
    const prediction = predict(strikePrice);
    const pUp = prediction?.pUp || 0.5;
    const pmUp = currentMarket?.oddsUp ?? currentMarket?.pmUp ?? 0.5;
    
    let timeRemainingMs = null;
    let marketDurationMs = null;
    if (currentMarket?.endDate && currentMarket?.startDate) {
      const endTime = new Date(currentMarket.endDate).getTime();
      const startTime = new Date(currentMarket.startDate).getTime();
      const now = Date.now();
      timeRemainingMs = endTime - now;
      marketDurationMs = endTime - startTime;
    }
    
    const orderbookUp = currentMarket?.orderbooks?.up || null;
    const orderbookDown = currentMarket?.orderbooks?.down || null;
    
    const edge = calculateEdge(pUp, pmUp, {
      marketId: currentMarket.marketId || currentMarket.id,
      currentPrice,
      strikePrice,
      timeRemainingMs,
      marketDurationMs,
      orderbookUp,
      orderbookDown
    });
    
    const positions = positionTracker.getAllPositions(currentMarket.marketId || currentMarket.id);
    const exitRecommendations = evaluateExitOpportunities(positions, edge, currentMarket);
    
    displayStatus(edge, positions, exitRecommendations);
    
    // Update every 5 seconds
    updateInterval = setInterval(async () => {
      await tradingLoop();
    }, 5000);

  } catch (error) {
    console.error(`${colors.red}Error during bot startup:${colors.reset}`, error.message);
    console.error(error.stack);
    isRunning = false;
    if (updateInterval) clearInterval(updateInterval);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log(`\n${colors.yellow}Shutting down bot...${colors.reset}`);
  isRunning = false;
  if (updateInterval) clearInterval(updateInterval);
  binanceWS.disconnect();
  console.log(`${colors.green}Bot stopped${colors.reset}`);
  process.exit(0);
});

// Run if executed directly
if (require.main === module) {
  runTestBot().catch(error => {
    console.error(`${colors.red}Fatal error:${colors.reset}`, error);
    process.exit(1);
  });
}

module.exports = { runTestBot };


