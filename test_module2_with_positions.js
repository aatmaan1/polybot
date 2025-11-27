/**
 * Module 2 Sandbox Test Script WITH POSITION TRACKING
 * Tests the Analysis Model with actual bot positions:
 * - Shows current positions
 * - Suggests entry opportunities (if capacity available)
 * - Evaluates exit opportunities for existing positions
 */

const readline = require('readline');
const binanceWS = require('./src/data/binance_ws');
const binanceREST = require('./src/data/binance_rest');
const state = require('./src/data/state');
const { extractFeatures } = require('./src/model/features');
const { predict } = require('./src/model/prediction');
const { calculateEdge } = require('./src/model/edge');
const { findMarketsByTimeframe, getMarketData } = require('./src/polymarket/market_monitor');
const { getLiveOddsFromSlug, getLiveOddsFromTokenIds } = require('./src/polymarket/odds');
const { scrapePriceToBeat } = require('./src/polymarket/web_scraper');
const { formatTime } = require('./src/utils/time');
const { getMaxPositionsPerMarket, getBetSize, hasReachedStopLoss, hasReachedTakeProfit } = require('./src/bot/trading_rules');
const { clearEdgeHistory } = require('./src/model/edge');
const positionTracker = require('./src/bot/position_tracker');
const tradingBot = require('./src/bot/trading_bot');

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

/**
 * Prompt user to select timeframe
 */
function promptTimeframe() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  return new Promise((resolve) => {
    console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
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
 * @param {string} timeframe - The timeframe to search for
 * @param {string} excludeMarketId - Optional: exclude this market ID (to find next market)
 */
async function findLatestMarketForTimeframe(timeframe, excludeMarketId = null) {
  try {
    const markets = await findMarketsByTimeframe(timeframe);
    
    if (!markets || markets.length === 0) {
      console.log(`${colors.red}✗ No ${timeframe} markets found${colors.reset}`);
      return null;
    }
    
    // Filter out excluded market if provided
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
    
    // Markets are already sorted by end date (soonest first)
    // The first one is the latest/current market
    const latestMarket = availableMarkets[0];
    
    console.log(`${colors.green}✓ Found latest ${timeframe} market: ${latestMarket.question || latestMarket.slug}${colors.reset}`);
    
    // Get comprehensive market data using getMarketData
    const marketData = await getMarketData(latestMarket);
    
    if (!marketData) {
      console.log(`${colors.yellow}⚠ Could not fetch comprehensive market data${colors.reset}`);
      return {
        ...latestMarket,
        marketId: latestMarket.id || latestMarket.conditionId || latestMarket.condition_id
      };
    }
    
    // Get price to beat (opening price) - scrape from Polymarket website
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
          // Silently fail - will use parsed strikePrice as fallback
        }
      }
    }
    
    // Try to get fresh odds using token IDs
    let freshOdds = null;
    if (marketData.upTokenId && marketData.downTokenId) {
      try {
        const hasActualTokenIds = marketData.upTokenId.toString().length > 10 && 
                                  marketData.downTokenId.toString().length > 10;
        
        if (hasActualTokenIds) {
          freshOdds = await getLiveOddsFromTokenIds(marketData.upTokenId, marketData.downTokenId);
        }
      } catch (error) {
        console.warn(`[Module2] Could not fetch fresh odds from token IDs: ${error.message}`);
      }
    }
    
    // Combine market data with fresh odds if available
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
    console.log(`${colors.yellow}⚠ No timeframe selected, cannot switch market${colors.reset}`);
    return false;
  }
  
  try {
    const currentMarketId = currentMarket?.marketId || currentMarket?.id || currentMarket?.conditionId || currentMarket?.condition_id;
    
    console.log(`\n${colors.bright}${colors.yellow}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bright}${colors.yellow}  Market Expired - Switching to Next Market${colors.reset}`);
    console.log(`${colors.bright}${colors.yellow}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);
    
    const nextMarket = await findLatestMarketForTimeframe(selectedTimeframe, currentMarketId);
    
    if (nextMarket) {
      const oldMarket = currentMarket?.question || currentMarket?.slug || 'Previous market';
      const oldMarketId = currentMarket?.marketId || currentMarket?.id;
      
      // Clear positions for old market
      if (oldMarketId) {
        positionTracker.clearMarket(oldMarketId);
      }
      
      currentMarket = nextMarket;
      console.log(`${colors.green}✓ Switched to next market${colors.reset}`);
      console.log(`  Old: ${oldMarket}`);
      console.log(`  New: ${nextMarket.question || nextMarket.slug}`);
      
      // Clear edge history for new market
      clearEdgeHistory();
      
      // Market data is already fetched in findLatestMarketForTimeframe using getMarketData()
      // Just log the odds if available
      if (nextMarket.oddsUp !== null && nextMarket.oddsUp !== undefined) {
        console.log(`  Odds: UP=${(nextMarket.oddsUp * 100).toFixed(2)}%, DOWN=${((nextMarket.oddsDown || (1 - nextMarket.oddsUp)) * 100).toFixed(2)}%\n`);
      } else {
        console.log(`  ${colors.yellow}⚠ Odds not available yet, will fetch on next update...${colors.reset}\n`);
      }
      
      return true;
    } else {
      console.log(`${colors.yellow}⚠ No next market found, will retry...${colors.reset}\n`);
      return false;
    }
  } catch (error) {
    console.error(`${colors.red}Error switching to next market:${colors.reset}`, error.message);
    return false;
  }
}

/**
 * Evaluate exit opportunities for existing positions
 */
function evaluateExitOpportunities(positions, edge, market, currentPrice) {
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
          const loss = initialValue - currentValue;
          const lossPercent = (loss / initialValue) * 100;
          recommendations.push({
            type: 'STOP_LOSS',
            priority: 'HIGH',
            reason: `Stop loss triggered: ${lossPercent.toFixed(2)}% loss ($${loss.toFixed(2)})`,
            positionId: position.id,
            direction: 'UP'
          });
        } else if (hasReachedTakeProfit(initialValue, currentValue)) {
          const profit = currentValue - initialValue;
          const profitPercent = (profit / initialValue) * 100;
          recommendations.push({
            type: 'TAKE_PROFIT',
            priority: 'HIGH',
            reason: `Take profit triggered: ${profitPercent.toFixed(2)}% profit ($${profit.toFixed(2)})`,
            positionId: position.id,
            direction: 'UP'
          });
        }
      }
      
      // Check edge flip (if edge now favors DOWN)
      if (edge.edgeDown > 0.05 && edge.action === 'BUY_DOWN') {
        recommendations.push({
          type: 'EDGE_FLIP',
          priority: 'MEDIUM',
          reason: `Edge flipped: Market now favors DOWN (edge: ${(edge.edgeDown * 100).toFixed(1)}%)`,
          positionId: position.id,
          direction: 'UP'
        });
      }
      
      // Check orderbook consolidation exit signal
      if (edge.exitRecommendations?.up?.shouldExit) {
        recommendations.push({
          type: 'ORDERBOOK_CONSOLIDATION',
          priority: edge.exitRecommendations.up.strength > 0.6 ? 'HIGH' : 'MEDIUM',
          reason: edge.exitRecommendations.up.reason,
          positionId: position.id,
          direction: 'UP'
        });
      }
      
      // Check market closing with unfavorable odds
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
          reason: `Market closing: UP odds at ${(pmUp * 100).toFixed(1)}% - position unlikely to win`,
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
          const loss = initialValue - currentValue;
          const lossPercent = (loss / initialValue) * 100;
          recommendations.push({
            type: 'STOP_LOSS',
            priority: 'HIGH',
            reason: `Stop loss triggered: ${lossPercent.toFixed(2)}% loss ($${loss.toFixed(2)})`,
            positionId: position.id,
            direction: 'DOWN'
          });
        } else if (hasReachedTakeProfit(initialValue, currentValue)) {
          const profit = currentValue - initialValue;
          const profitPercent = (profit / initialValue) * 100;
          recommendations.push({
            type: 'TAKE_PROFIT',
            priority: 'HIGH',
            reason: `Take profit triggered: ${profitPercent.toFixed(2)}% profit ($${profit.toFixed(2)})`,
            positionId: position.id,
            direction: 'DOWN'
          });
        }
      }
      
      // Check edge flip (if edge now favors UP)
      if (edge.edgeUp > 0.05 && edge.action === 'BUY_UP') {
        recommendations.push({
          type: 'EDGE_FLIP',
          priority: 'MEDIUM',
          reason: `Edge flipped: Market now favors UP (edge: ${(edge.edgeUp * 100).toFixed(1)}%)`,
          positionId: position.id,
          direction: 'DOWN'
        });
      }
      
      // Check orderbook consolidation exit signal
      if (edge.exitRecommendations?.down?.shouldExit) {
        recommendations.push({
          type: 'ORDERBOOK_CONSOLIDATION',
          priority: edge.exitRecommendations.down.strength > 0.6 ? 'HIGH' : 'MEDIUM',
          reason: edge.exitRecommendations.down.reason,
          positionId: position.id,
          direction: 'DOWN'
        });
      }
      
      // Check market closing with unfavorable odds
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
          reason: `Market closing: UP odds at ${(pmUp * 100).toFixed(1)}% - DOWN position unlikely to win`,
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
 * Generate entry recommendations based on capacity
 */
function generateEntryRecommendations(edge, positions, maxPositions) {
  const recommendations = [];
  
  const upCount = positions.up?.length || 0;
  const downCount = positions.down?.length || 0;
  const totalCount = upCount + downCount;
  
  // If we have capacity (less than max positions)
  if (totalCount < maxPositions) {
    const canBuyUp = upCount < maxPositions && edge.action === 'BUY_UP' && edge.edgeUp > 0.05;
    const canBuyDown = downCount < maxPositions && edge.action === 'BUY_DOWN' && edge.edgeDown > 0.05;
    
    if (canBuyUp) {
      recommendations.push({
        type: 'ENTRY',
        direction: 'UP',
        priority: edge.edgeUp > 0.15 ? 'HIGH' : edge.edgeUp > 0.10 ? 'MEDIUM' : 'LOW',
        reason: `BUY UP opportunity: Edge ${(edge.edgeUp * 100).toFixed(1)}% - ${edge.reason}`,
        edge: edge.edgeUp,
        currentPositions: `${upCount}/${maxPositions} UP positions`
      });
    }
    
    if (canBuyDown) {
      recommendations.push({
        type: 'ENTRY',
        direction: 'DOWN',
        priority: edge.edgeDown > 0.15 ? 'HIGH' : edge.edgeDown > 0.10 ? 'MEDIUM' : 'LOW',
        reason: `BUY DOWN opportunity: Edge ${(edge.edgeDown * 100).toFixed(1)}% - ${edge.reason}`,
        edge: edge.edgeDown,
        currentPositions: `${downCount}/${maxPositions} DOWN positions`
      });
    }
  }
  
  return recommendations;
}

/**
 * Display Module 2 analysis results WITH POSITION TRACKING
 */
function displayAnalysis() {
  console.clear();
  
  // Get essential data
  const currentPrice = state.getCurrentPrice();
  if (!currentPrice) {
    console.log(`${colors.red}✗ No price data available${colors.reset}\n`);
    return;
  }

  const strikePrice = currentMarket?.openingPrice?.openPrice || currentMarket?.strikePrice;
  const prediction = predict(strikePrice);
  if (!prediction || !prediction.pUp) {
    console.log(`${colors.red}✗ Failed to generate prediction${colors.reset}\n`);
    return;
  }

  const pUp = prediction.pUp;
  let pmUp = currentMarket?.oddsUp ?? currentMarket?.pmUp ?? null;
  if (pmUp === null) {
    console.log(`${colors.yellow}⚠️  No Polymarket odds available${colors.reset}\n`);
    return;
  }

  // === MODULE 2: Edge Calculation ===
  const marketId = currentMarket?.marketId || currentMarket?.id;
  
  // Calculate time remaining and duration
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
  
  // Get orderbooks
  const orderbookUp = currentMarket?.orderbooks?.up || null;
  const orderbookDown = currentMarket?.orderbooks?.down || null;
  
  const edge = calculateEdge(pUp, pmUp, {
    marketId,
    currentPrice,
    strikePrice,
    timeRemainingMs,
    marketDurationMs,
    orderbookUp,
    orderbookDown
  });
  
  // Get current positions
  const positions = positionTracker.getAllPositions(marketId);
  const maxPositions = getMaxPositionsPerMarket();
  
  // Evaluate exit opportunities
  const exitRecommendations = evaluateExitOpportunities(positions, edge, currentMarket, currentPrice);
  
  // Generate entry recommendations
  const entryRecommendations = generateEntryRecommendations(edge, positions, maxPositions);
  
  // ============================================
  // CONSOLIDATED SUMMARY WITH POSITIONS
  // ============================================
  console.log(`\n${colors.bright}${colors.cyan}╔═══════════════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}                    ${colors.bright}📊 TRADING SUMMARY${colors.reset}                    ${colors.bright}${colors.cyan}║${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  
  // Key Metrics Row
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
  
  // Calculate price difference
  const priceDiff = currentPrice && strikePrice ? currentPrice - strikePrice : null;
  const priceDiffStr = priceDiff !== null 
    ? `${priceDiff >= 0 ? '+' : ''}$${Math.abs(priceDiff).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : 'N/A';
  const priceDiffColor = priceDiff !== null ? (priceDiff >= 0 ? colors.green : colors.red) : colors.reset;
  
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}Price:${colors.reset} $${currentPrice?.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) || 'N/A'}  │  ${colors.bright}Price to Beat:${colors.reset} $${strikePrice?.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) || 'N/A'}  │  ${colors.bright}Diff:${colors.reset} ${priceDiffColor}${priceDiffStr}${colors.reset}  ${colors.bright}${colors.cyan}║${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}Time Remaining:${colors.reset} ${timeRemainingStr}  ${colors.bright}${colors.cyan}║${colors.reset}`);
  
  // Model vs Market Comparison
  const modelUpPercent = (pUp * 100).toFixed(1);
  const marketUpPercent = (pmUp * 100).toFixed(1);
  const diff = pUp - pmUp;
  const diffColor = Math.abs(diff) < 0.02 ? colors.yellow : diff > 0 ? colors.green : colors.red;
  const diffPercent = (Math.abs(diff) * 100).toFixed(1);
  
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}Model:${colors.reset} ${colors.green}${modelUpPercent}% UP${colors.reset}  │  ${colors.bright}Market:${colors.reset} ${colors.cyan}${marketUpPercent}% UP${colors.reset}  │  ${colors.bright}Edge:${colors.reset} ${diffColor}${diff > 0 ? '+' : ''}${diffPercent}%${colors.reset}  ${colors.bright}${colors.cyan}║${colors.reset}`);
  
  // Signal Position Bar
  if (edge.signalBarChart) {
    const positionPercent = edge.signalAdjustedPosition !== undefined 
      ? (edge.signalAdjustedPosition * 100).toFixed(1)
      : (edge.signalPosition * 100).toFixed(1);
    let positionColor = colors.yellow;
    if (edge.signalAdjustedPosition > 0.3) positionColor = colors.green;
    else if (edge.signalAdjustedPosition < -0.3) positionColor = colors.red;
    
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}Signal:${colors.reset} ${positionColor}${positionPercent}%${colors.reset}  ${edge.signalBarChart}  ${colors.bright}${colors.cyan}║${colors.reset}`);
  }
  
  // Current Positions Display
  const upCount = positions.up?.length || 0;
  const downCount = positions.down?.length || 0;
  const totalPositions = upCount + downCount;
  
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}Positions:${colors.reset} UP ${colors.green}${upCount}${colors.reset}/${maxPositions}  │  DOWN ${colors.red}${downCount}${colors.reset}/${maxPositions}  │  Total: ${totalPositions}/${maxPositions * 2}  ${colors.bright}${colors.cyan}║${colors.reset}`);
  
  // Market Prices (Compact)
  const bestBidAskUp = currentMarket?.bestBidAskUp || currentMarket?.bestBidAsk?.up;
  const bestBidAskDown = currentMarket?.bestBidAskDown || currentMarket?.bestBidAsk?.down;
  
  if (bestBidAskUp && bestBidAskUp.ask !== null && bestBidAskDown && bestBidAskDown.ask !== null) {
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}Prices:${colors.reset} UP ${colors.green}${bestBidAskUp.ask.toFixed(4)}${colors.reset} / DOWN ${colors.red}${bestBidAskDown.ask.toFixed(4)}${colors.reset}  ${colors.bright}${colors.cyan}║${colors.reset}`);
  }
  
  console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  
  // CURRENT POSITIONS DETAILS
  if (totalPositions > 0) {
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}📋 CURRENT POSITIONS:${colors.reset} ${' '.repeat(50)} ${colors.bright}${colors.cyan}║${colors.reset}`);
    
    // Display UP positions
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
        
        console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${idx + 1}. ${colors.green}UP${colors.reset} | Entry: ${pos.entryPrice.toFixed(4)} | Size: ${pos.positionSize.toFixed(4)} | PnL: ${pnlColor}${pnlStr}${colors.reset}  ${colors.bright}${colors.cyan}║${colors.reset}`);
      });
    }
    
    // Display DOWN positions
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
        
        console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${idx + 1}. ${colors.red}DOWN${colors.reset} | Entry: ${pos.entryPrice.toFixed(4)} | Size: ${pos.positionSize.toFixed(4)} | PnL: ${pnlColor}${pnlStr}${colors.reset}  ${colors.bright}${colors.cyan}║${colors.reset}`);
      });
    }
    
    console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  }
  
  // EXIT RECOMMENDATIONS
  if (exitRecommendations.length > 0) {
    // Sort by priority
    const priorityOrder = { 'HIGH': 3, 'MEDIUM': 2, 'LOW': 1 };
    exitRecommendations.sort((a, b) => priorityOrder[b.priority] - priorityOrder[a.priority]);
    
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}🔴 EXIT RECOMMENDATIONS:${colors.reset} ${' '.repeat(45)} ${colors.bright}${colors.cyan}║${colors.reset}`);
    
    exitRecommendations.forEach((rec, idx) => {
      const priorityColor = rec.priority === 'HIGH' ? colors.red : rec.priority === 'MEDIUM' ? colors.yellow : colors.cyan;
      const typeIcon = rec.type === 'STOP_LOSS' ? '🛑' : rec.type === 'TAKE_PROFIT' ? '💰' : rec.type === 'EDGE_FLIP' ? '🔄' : rec.type === 'ORDERBOOK_CONSOLIDATION' ? '📊' : '⏰';
      
      console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${typeIcon} ${priorityColor}[${rec.priority}]${colors.reset} ${rec.direction} Position #${rec.positionId.substring(0, 8)}...  ${colors.bright}${colors.cyan}║${colors.reset}`);
      const reasonLines = rec.reason.match(/.{1,60}/g) || [rec.reason];
      reasonLines.forEach(line => {
        const padding = ' '.repeat(65 - line.length);
        console.log(`${colors.bright}${colors.cyan}║${colors.reset}    ${colors.yellow}${line}${padding}${colors.reset}${colors.bright}${colors.cyan}║${colors.reset}`);
      });
    });
    
    console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  }
  
  // ENTRY RECOMMENDATIONS (if no positions or capacity available)
  if (entryRecommendations.length > 0) {
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}🟢 ENTRY RECOMMENDATIONS:${colors.reset} ${' '.repeat(44)} ${colors.bright}${colors.cyan}║${colors.reset}`);
    
    entryRecommendations.forEach((rec, idx) => {
      const priorityColor = rec.priority === 'HIGH' ? colors.green : rec.priority === 'MEDIUM' ? colors.yellow : colors.cyan;
      const directionColor = rec.direction === 'UP' ? colors.green : colors.red;
      
      console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${priorityColor}[${rec.priority}]${colors.reset} ${directionColor}BUY ${rec.direction}${colors.reset} | Edge: ${(rec.edge * 100).toFixed(1)}% | ${rec.currentPositions}  ${colors.bright}${colors.cyan}║${colors.reset}`);
      const reasonLines = rec.reason.match(/.{1,60}/g) || [rec.reason];
      reasonLines.forEach(line => {
        const padding = ' '.repeat(65 - line.length);
        console.log(`${colors.bright}${colors.cyan}║${colors.reset}    ${colors.yellow}${line}${padding}${colors.reset}${colors.bright}${colors.cyan}║${colors.reset}`);
      });
    });
    
    console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  }
  
  // ACTION RECOMMENDATION - PROMINENT
  let actionColor = colors.yellow;
  let actionIcon = '⏸';
  if (edge.action === 'BUY_UP') {
    actionColor = colors.green;
    actionIcon = '🟢';
  } else if (edge.action === 'BUY_DOWN') {
    actionColor = colors.green;
    actionIcon = '🔴';
  } else if (edge.action === 'NO_TRADE') {
    actionColor = colors.yellow;
    actionIcon = '⏸';
  }
  
  const actionText = edge.action === 'BUY_UP' ? 'BUY UP' : edge.action === 'BUY_DOWN' ? 'BUY DOWN' : 'NO TRADE';
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}${actionIcon} ACTION:${colors.reset} ${actionColor}${colors.bright}${actionText}${colors.reset}${' '.repeat(60 - actionText.length)}${colors.bright}${colors.cyan}║${colors.reset}`);
  
  // Reason (wrapped if needed)
  const reasonLines = edge.reason.match(/.{1,65}/g) || [edge.reason];
  reasonLines.forEach((line, idx) => {
    const padding = ' '.repeat(65 - line.length);
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${colors.yellow}${line}${padding}${colors.reset}${colors.bright}${colors.cyan}║${colors.reset}`);
  });
  
  // Key Factors (if action is not NO_TRADE)
  if (edge.action !== 'NO_TRADE') {
    const factors = [];
    
    // Market flexibility
    if (edge.marketFlexibility && edge.marketFlexibility.flexibility < 0.4) {
      factors.push(`${colors.red}⚠ Low market flexibility${colors.reset}`);
    }
    
    // Price feasibility
    if (edge.priceFeasibility && !edge.priceFeasibility.feasible) {
      factors.push(`${colors.red}⚠ Price movement unlikely${colors.reset}`);
    }
    
    // Consolidation
    if (edge.orderbookConsolidation && edge.orderbookConsolidation.signal !== 'NEUTRAL' && edge.orderbookConsolidation.strength > 0.5) {
      const consolidationColor = edge.orderbookConsolidation.signal === 'UP' ? colors.green : colors.red;
      factors.push(`${consolidationColor}📊 ${edge.orderbookConsolidation.signal} consolidating${colors.reset}`);
    }
    
    if (factors.length > 0) {
      console.log(`${colors.bright}${colors.cyan}║${colors.reset}`);
      factors.forEach(factor => {
        const padding = ' '.repeat(65 - factor.replace(/\x1b\[[0-9;]*m/g, '').length);
        console.log(`${colors.bright}${colors.cyan}║${colors.reset}  ${factor}${padding}${colors.bright}${colors.cyan}║${colors.reset}`);
      });
    }
  }
  
  console.log(`${colors.bright}${colors.cyan}╚═══════════════════════════════════════════════════════════════════════╝${colors.reset}\n`);
  
  // Market URL (at bottom)
  if (currentMarket && currentMarket.slug) {
    const marketUrl = `https://polymarket.com/event/${currentMarket.slug}`;
    console.log(`Market URL: ${colors.cyan}${marketUrl}${colors.reset}\n`);
  }
  console.log(`${colors.cyan}Last Updated: ${formatTime(Date.now())} | Updates every 5 seconds${colors.reset}`);
  console.log(`${colors.cyan}Press Ctrl+C to stop${colors.reset}\n`);
}

/**
 * Fetch Polymarket odds for current market
 */
async function updatePolymarketOdds() {
  try {
    if (!currentMarket || !selectedTimeframe) {
      return;
    }

    // Check if market has expired
    if (isMarketExpired(currentMarket)) {
      await switchToNextMarket();
      return;
    }

    // Get fresh market data
    const marketData = await getMarketData(currentMarket);
    if (!marketData) {
      return;
    }

    // Get price to beat (opening price) - preserve existing or scrape if missing
    let openingPrice = currentMarket?.openingPrice?.openPrice || null;
    let strikePrice = currentMarket?.strikePrice || marketData.strikePrice;
    
    // Only scrape if we don't have it yet and it's a BTC market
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
          // Silently fail - will use parsed strikePrice as fallback
        }
      }
    }

    // Try to get fresh odds using token IDs
    let freshOdds = null;
    if (marketData.upTokenId && marketData.downTokenId) {
      try {
        const hasActualTokenIds = marketData.upTokenId.toString().length > 10 && 
                                  marketData.downTokenId.toString().length > 10;
        
        if (hasActualTokenIds) {
          freshOdds = await getLiveOddsFromTokenIds(marketData.upTokenId, marketData.downTokenId);
        }
      } catch (error) {
        // Silently fail - will use marketData odds as fallback
      }
    }

    // Update current market with fresh data
    const oddsUp = freshOdds?.odds?.up ?? marketData.odds?.up ?? currentMarket.oddsUp;
    const oddsDown = freshOdds?.odds?.down ?? marketData.odds?.down ?? currentMarket.oddsDown;
    
    if (oddsUp !== null && oddsUp !== undefined) {
      currentMarket.oddsUp = oddsUp;
      currentMarket.pmUp = oddsUp;
      currentMarket.oddsDown = oddsDown;
      currentMarket.bestBidAskUp = freshOdds?.bestBidAsk?.up ?? marketData.bestBidAsk?.up ?? currentMarket.bestBidAskUp;
      currentMarket.bestBidAskDown = freshOdds?.bestBidAsk?.down ?? marketData.bestBidAsk?.down ?? currentMarket.bestBidAskDown;
      currentMarket.orderbooks = freshOdds?.orderbooks ?? marketData.orderbooks ?? currentMarket.orderbooks;
      
      // Update other market data fields
      currentMarket.endDate = marketData.endDate || currentMarket.endDate;
      currentMarket.timeRemaining = marketData.timeRemaining || currentMarket.timeRemaining;
      currentMarket.upTokenId = marketData.upTokenId || currentMarket.upTokenId;
      currentMarket.downTokenId = marketData.downTokenId || currentMarket.downTokenId;
      
      // Preserve/update opening price and strike price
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
    // Silently fail - will retry next iteration
    console.error(`[Module2] Error updating Polymarket odds:`, error.message);
  }
}

/**
 * Check and handle market expiration
 */
async function checkMarketExpiration() {
  if (!currentMarket || !selectedTimeframe) {
    return;
  }
  
  if (isMarketExpired(currentMarket)) {
    await switchToNextMarket();
  }
}

/**
 * Run the sandbox test
 */
async function runSandbox() {
  console.log(`${colors.bright}${colors.cyan}Starting Module 2 Sandbox Test WITH POSITION TRACKING...${colors.reset}\n`);

  try {
    // Step 1: Initialize Module 1 (Live BTC Data)
    console.log(`${colors.yellow}[1/4] Initializing Module 1: Fetching historical BTC data...${colors.reset}`);
    await binanceREST.coldStart();
    console.log(`${colors.green}✓ Module 1 initialized${colors.reset}\n`);

    // Step 2: Connect WebSocket for live updates
    console.log(`${colors.yellow}[2/4] Connecting to Binance WebSocket for live data...${colors.reset}`);
    binanceWS.connect();
    await new Promise(resolve => setTimeout(resolve, 3000));
    console.log(`${colors.green}✓ WebSocket connected${colors.reset}\n`);

    // Step 3: Select timeframe and find market
    console.log(`${colors.yellow}[3/4] Selecting market timeframe...${colors.reset}`);
    selectedTimeframe = await promptTimeframe();
    console.log(`${colors.green}✓ Selected timeframe: ${selectedTimeframe}${colors.reset}\n`);

    console.log(`${colors.yellow}[4/4] Finding latest ${selectedTimeframe} market...${colors.reset}`);
    currentMarket = await findLatestMarketForTimeframe(selectedTimeframe);
    
    if (!currentMarket) {
      console.log(`${colors.red}✗ Failed to find market${colors.reset}`);
      process.exit(1);
    }
    
    console.log(`${colors.green}✓ Market found${colors.reset}\n`);

    // Initialize trading bot (for position tracking)
    await tradingBot.initialize();

    // Start update loop
    console.log(`${colors.bright}${colors.green}Starting analysis loop...${colors.reset}\n`);
    
    // Initial display
    displayAnalysis();
    
    // Update every 5 seconds
    updateInterval = setInterval(async () => {
      await checkMarketExpiration();
      await updatePolymarketOdds();
      displayAnalysis();
    }, 5000);

  } catch (error) {
    console.error(`${colors.red}Error during sandbox test:${colors.reset}`, error.message);
    console.error(error.stack);
    if (updateInterval) clearInterval(updateInterval);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log(`\n${colors.yellow}Shutting down...${colors.reset}`);
  if (updateInterval) clearInterval(updateInterval);
  binanceWS.disconnect();
  process.exit(0);
});

// Run if executed directly
if (require.main === module) {
  runSandbox().catch(error => {
    console.error(`${colors.red}Fatal error:${colors.reset}`, error);
    process.exit(1);
  });
}

module.exports = { runSandbox };

