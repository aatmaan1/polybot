/**
 * Module 2 Sandbox Test Script
 * Tests the Analysis Model by combining:
 * - Module 1: Live BTC data (trades, candles, orderbook)
 * - Module 3: Polymarket odds (pm_up)
 * - Module 2: Analysis (features → prediction → edge)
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
const { formatTime } = require('./src/utils/time');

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
    console.log('Available timeframes:');
    console.log(`  ${colors.green}1${colors.reset}. 15 minutes (15m)`);
    console.log(`  ${colors.green}2${colors.reset}. 1 hour (1h)`);
    console.log(`  ${colors.green}3${colors.reset}. 4 hours (4h)`);
    console.log(`  ${colors.green}4${colors.reset}. Daily`);
    console.log(`  ${colors.green}5${colors.reset}. Weekly`);
    console.log(`  ${colors.green}6${colors.reset}. Monthly`);
    console.log('');
    
    rl.question(`${colors.bright}Select timeframe (1-6): ${colors.reset}`, (answer) => {
      rl.close();
      
      const timeframeMap = {
        '1': '15m',
        '2': '1h',
        '3': '4h',
        '4': 'daily',
        '5': 'weekly',
        '6': 'monthly'
      };
      
      const timeframe = timeframeMap[answer.trim()];
      if (timeframe) {
        resolve(timeframe);
      } else {
        console.log(`${colors.yellow}Invalid selection. Defaulting to 15m...${colors.reset}\n`);
        resolve('15m');
      }
    });
  });
}

/**
 * Check if current market has expired
 */
function isMarketExpired(market) {
  if (!market) return true;
  
  const endDate = market.endDate || market.end_date_iso;
  if (!endDate) return false; // Can't determine, assume not expired
  
  const endTime = new Date(endDate).getTime();
  const now = Date.now();
  
  return endTime <= now;
}

/**
 * Find latest market for selected timeframe
 * @param {string} timeframe - The timeframe to search for
 * @param {string} excludeMarketId - Optional: exclude this market ID (to find next market)
 */
async function findLatestMarketForTimeframe(timeframe, excludeMarketId = null) {
  console.log(`${colors.yellow}Finding latest ${timeframe} market...${colors.reset}`);
  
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
    
    // Get comprehensive market data using getMarketData (same as live_market_monitor_interactive.js)
    const marketData = await getMarketData(latestMarket);
    
    if (!marketData) {
      console.log(`${colors.yellow}⚠ Could not fetch comprehensive market data${colors.reset}`);
      return {
        ...latestMarket,
        marketId: latestMarket.id || latestMarket.conditionId || latestMarket.condition_id
      };
    }
    
    // Try to get fresh odds using token IDs (same approach as LiveMarketMonitor)
    let freshOdds = null;
    if (marketData.upTokenId && marketData.downTokenId) {
      try {
        // Check if we have actual token IDs (long numbers) or just indices
        const hasActualTokenIds = marketData.upTokenId.toString().length > 10 && 
                                  marketData.downTokenId.toString().length > 10;
        
        if (hasActualTokenIds) {
          // Use actual token IDs to get fresh odds from CLOB REST API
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
      currentMarket = nextMarket;
      
      console.log(`${colors.green}✓ Switched to next market${colors.reset}`);
      console.log(`  Old: ${oldMarket}`);
      console.log(`  New: ${nextMarket.question || nextMarket.slug}`);
      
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
 * Display Module 2 analysis results
 */
function displayAnalysis() {
  console.clear();
  console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}  MODULE 2 SANDBOX - Analysis Model (Features → Prediction → Edge)${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);

  // === MODULE 1: Live BTC Data ===
  console.log(`${colors.bright}${colors.blue}┌─ MODULE 1: Live BTC Data ─────────────────────────────────────────────┐${colors.reset}`);
  const currentPrice = state.getCurrentPrice();
  if (currentPrice) {
    console.log(`${colors.green}│ Current BTC Price: $${currentPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${colors.reset}`);
  } else {
    console.log(`${colors.red}│ ✗ No price data available${colors.reset}`);
    console.log(`${colors.bright}${colors.blue}└──────────────────────────────────────────────────────────────────────┘${colors.reset}\n`);
    return;
  }

  const trades = state.getRecentTrades(100);
  const candles1m = state.getRecentCandles('1m', 50);
  const orderbook = state.getOrderbook();
  
  console.log(`│ Trades: ${trades.length} | 1m Candles: ${candles1m.length} | Orderbook: ${orderbook ? '✓' : '✗'}`);
  console.log(`${colors.bright}${colors.blue}└──────────────────────────────────────────────────────────────────────┘${colors.reset}\n`);

  // === MODULE 3: Polymarket Odds ===
  console.log(`${colors.bright}${colors.magenta}┌─ MODULE 3: Polymarket Market Data ───────────────────────────────────┐${colors.reset}`);
  if (currentMarket) {
    console.log(`│ Timeframe: ${colors.bright}${selectedTimeframe || 'N/A'}${colors.reset}`);
    console.log(`│ Market: ${currentMarket.question || currentMarket.slug || 'N/A'}`);
    console.log(`│ Market ID: ${currentMarket.marketId || currentMarket.id || 'N/A'}`);
    if (currentMarket.timeRemaining && !currentMarket.timeRemaining.expired) {
      console.log(`│ Time Remaining: ${currentMarket.timeRemaining.formatted}`);
    } else if (currentMarket.endDate) {
      const endDate = new Date(currentMarket.endDate);
      const now = Date.now();
      const remaining = endDate.getTime() - now;
      if (remaining > 0) {
        const hours = Math.floor(remaining / (1000 * 60 * 60));
        const minutes = Math.floor((remaining % (1000 * 60 * 60)) / (1000 * 60));
        console.log(`│ Time Remaining: ${hours}h ${minutes}m`);
      }
    }
  } else {
    console.log(`${colors.yellow}│ ⚠️  No market found - searching...${colors.reset}`);
  }
  console.log(`${colors.bright}${colors.magenta}└──────────────────────────────────────────────────────────────────────┘${colors.reset}\n`);

  // === MODULE 2: Features ===
  console.log(`${colors.bright}${colors.cyan}┌─ MODULE 2.1: Feature Extraction ──────────────────────────────────────┐${colors.reset}`);
  const features = extractFeatures();
  
  if (!features) {
    console.log(`${colors.red}│ ✗ Insufficient data to extract features${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}└──────────────────────────────────────────────────────────────────────┘${colors.reset}\n`);
    return;
  }

  // Display key features
  if (features.momentum) {
    const m = features.momentum;
    const momentumColor = m.fast > 0 ? colors.green : colors.red;
    console.log(`│ Momentum (1m):`);
    console.log(`│   Fast:   ${momentumColor}${m.fast !== null ? (m.fast * 100).toFixed(2) + '%' : 'N/A'}${colors.reset}`);
    console.log(`│   Medium: ${m.medium !== null ? (m.medium * 100).toFixed(2) + '%' : 'N/A'}`);
    console.log(`│   Slow:   ${m.slow !== null ? (m.slow * 100).toFixed(2) + '%' : 'N/A'}`);
  }

  console.log(`│ Orderbook Imbalance: ${features.orderbookImbalance > 0 ? colors.green : colors.red}${(features.orderbookImbalance * 100).toFixed(2)}%${colors.reset} ${features.orderbookImbalance > 0 ? '(bullish)' : '(bearish)'}`);
  console.log(`│ Volume Imbalance: ${features.volumeImbalance > 0 ? colors.green : colors.red}${(features.volumeImbalance * 100).toFixed(2)}%${colors.reset} ${features.volumeImbalance > 0 ? '(buy pressure)' : '(sell pressure)'}`);
  
  if (features.supportResistance) {
    const sr = features.supportResistance;
    console.log(`│ Support/Resistance:`);
    console.log(`│   Support: $${sr.support?.toFixed(2) || 'N/A'} (${sr.distanceToSupport?.toFixed(2) || 'N/A'}% away)`);
    console.log(`│   Resistance: $${sr.resistance?.toFixed(2) || 'N/A'} (${sr.distanceToResistance?.toFixed(2) || 'N/A'}% away)`);
    if (sr.nearSupport) console.log(`│   ${colors.green}⚠ Near Support (bounce potential)${colors.reset}`);
    if (sr.nearResistance) console.log(`│   ${colors.red}⚠ Near Resistance (rejection risk)${colors.reset}`);
  }

  console.log(`│ Volatility (1m): ${(features.volatility * 100).toFixed(4)}%`);
  console.log(`│ Price vs VWAP: ${features.priceVsVWAP > 0 ? colors.green : colors.red}${features.priceVsVWAP.toFixed(2)}%${colors.reset}`);
  
  console.log(`${colors.bright}${colors.cyan}└──────────────────────────────────────────────────────────────────────┘${colors.reset}\n`);

  // === MODULE 2: Prediction ===
  console.log(`${colors.bright}${colors.cyan}┌─ MODULE 2.2: Prediction Model ────────────────────────────────────────┐${colors.reset}`);
  
  // Get strike price from market
  const strikePrice = currentMarket?.strikePrice;
  const prediction = predict(strikePrice);
  
  if (!prediction || !prediction.pUp) {
    console.log(`${colors.red}│ ✗ Failed to generate prediction${colors.reset}`);
    console.log(`${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}└──────────────────────────────────────────────────────────────────────┘${colors.reset}\n`);
    return;
  }

  const pUp = prediction.pUp;
  const pDown = prediction.pDown;
  const pUpPercent = (pUp * 100).toFixed(2);
  const pDownPercent = (pDown * 100).toFixed(2);

  // Visual probability bars
  const barLength = 40;
  const upBarLength = Math.round(pUp * barLength);
  const downBarLength = barLength - upBarLength;
  const upBar = '█'.repeat(upBarLength);
  const downBar = '█'.repeat(downBarLength);

  console.log(`│ Model Probability (Beat Strike Price):`);
  if (strikePrice && prediction.currentPrice) {
    const priceDiff = prediction.currentPrice - strikePrice;
    const priceDiffPercent = ((priceDiff / strikePrice) * 100).toFixed(2);
    const direction = priceDiff >= 0 ? 'ABOVE' : 'BELOW';
    const directionColor = priceDiff >= 0 ? colors.green : colors.red;
    
    console.log(`│   Strike Price: $${strikePrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    console.log(`│   Current Price: $${prediction.currentPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${directionColor}${direction}${colors.reset} by ${Math.abs(priceDiffPercent)}%)`);
    if (prediction.strikeAdjustment !== 0) {
      const adjColor = prediction.strikeAdjustment > 0 ? colors.green : colors.red;
      console.log(`│   Strike Adjustment: ${adjColor}${prediction.strikeAdjustment > 0 ? '+' : ''}${(prediction.strikeAdjustment * 100).toFixed(2)}%${colors.reset}`);
    }
  } else if (strikePrice) {
    console.log(`│   Strike Price: $${strikePrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    console.log(`│   ${colors.yellow}Current price not available${colors.reset}`);
  } else {
    console.log(`│   ${colors.yellow}Strike price not available - using general UP/DOWN prediction${colors.reset}`);
  }
  
  console.log(`│`);
  console.log(`│   UP (Beat Strike):   ${colors.green}${pUpPercent}%${colors.reset} ${colors.green}${upBar}${colors.reset}`);
  console.log(`│   DOWN (Miss Strike): ${colors.red}${pDownPercent}%${colors.reset} ${colors.red}${downBar}${colors.reset}`);
  console.log(`│`);
  
  if (strikePrice && prediction.currentPrice) {
    const needsToGoUp = prediction.currentPrice < strikePrice;
    const predictionDirection = pUp > 0.5 ? 'WILL BEAT' : 'WILL MISS';
    const predictionColor = pUp > 0.5 ? colors.green : colors.red;
    console.log(`│ ${colors.bright}Model says: BTC ${predictionColor}${predictionDirection}${colors.reset} strike price (${pUpPercent}% probability)`);
  } else {
    console.log(`│ ${colors.bright}Model says: BTC will ${pUp > 0.5 ? colors.green + 'GO UP' : colors.red + 'GO DOWN'}${colors.reset} (${pUpPercent}% probability)`);
  }
  console.log(`${colors.bright}${colors.cyan}└──────────────────────────────────────────────────────────────────────┘${colors.reset}\n`);

  // === MODULE 3: Polymarket Odds ===
  console.log(`${colors.bright}${colors.magenta}┌─ MODULE 3: Polymarket Market Odds ──────────────────────────────────┐${colors.reset}`);
  
  let pmUp = null;
  if (currentMarket && currentMarket.oddsUp !== null && currentMarket.oddsUp !== undefined) {
    pmUp = currentMarket.oddsUp;
  } else if (currentMarket && currentMarket.pmUp !== null && currentMarket.pmUp !== undefined) {
    pmUp = currentMarket.pmUp;
  }

  if (pmUp === null) {
    console.log(`${colors.yellow}│ ⚠️  No Polymarket odds available yet${colors.reset}`);
    console.log(`${colors.bright}${colors.magenta}└──────────────────────────────────────────────────────────────────────┘${colors.reset}\n`);
    return;
  }

  const pmUpPercent = (pmUp * 100).toFixed(2);
  const pmDownPercent = ((1 - pmUp) * 100).toFixed(2);

  const pmUpBarLength = Math.round(pmUp * barLength);
  const pmDownBarLength = barLength - pmUpBarLength;
  const pmUpBar = '█'.repeat(pmUpBarLength);
  const pmDownBar = '█'.repeat(pmDownBarLength);

  console.log(`│ Market Probability:`);
  console.log(`│   UP:   ${colors.green}${pmUpPercent}%${colors.reset} ${colors.green}${pmUpBar}${colors.reset}`);
  console.log(`│   DOWN: ${colors.red}${pmDownPercent}%${colors.reset} ${colors.red}${pmDownBar}${colors.reset}`);
  console.log(`│`);
  console.log(`│ ${colors.bright}Market says: BTC will ${pmUp > 0.5 ? colors.green + 'GO UP' : colors.red + 'GO DOWN'}${colors.reset} in next 15 minutes`);
  console.log(`${colors.bright}${colors.magenta}└──────────────────────────────────────────────────────────────────────┘${colors.reset}\n`);

  // === MODULE 2: Edge Calculation ===
  console.log(`${colors.bright}${colors.cyan}┌─ MODULE 2.3: Edge Calculation ────────────────────────────────────────┐${colors.reset}`);
  const edge = calculateEdge(pUp, pmUp);
  
  console.log(`│ Model Probability (pUp):    ${pUpPercent}%`);
  console.log(`│ Market Probability (pmUp):  ${pmUpPercent}%`);
  console.log(`│`);
  
  const edgeUpPercent = (edge.edgeUp * 100).toFixed(2);
  const edgeDownPercent = (edge.edgeDown * 100).toFixed(2);
  
  const edgeUpColor = edge.edgeUp > 0 ? colors.green : colors.red;
  const edgeDownColor = edge.edgeDown > 0 ? colors.green : colors.red;
  
  console.log(`│ Edge UP:   ${edgeUpColor}${edge.edgeUp > 0 ? '+' : ''}${edgeUpPercent}%${colors.reset} (Model ${edge.edgeUp > 0 ? 'higher' : 'lower'} than market)`);
  console.log(`│ Edge DOWN: ${edgeDownColor}${edge.edgeDown > 0 ? '+' : ''}${edgeDownPercent}%${colors.reset} (Model ${edge.edgeDown > 0 ? 'higher' : 'lower'} than market)`);
  console.log(`│`);
  
  // Visual comparison
  console.log(`│`);
  console.log(`│ ${colors.bright}Comparison:${colors.reset}`);
  const diff = pUp - pmUp;
  const diffPercent = (Math.abs(diff) * 100).toFixed(2);
  if (Math.abs(diff) < 0.02) {
    console.log(`│   ${colors.yellow}Model and market agree (difference: ${diffPercent}%)${colors.reset}`);
  } else if (diff > 0) {
    console.log(`│   ${colors.green}Model is ${diffPercent}% MORE bullish than market${colors.reset}`);
  } else {
    console.log(`│   ${colors.red}Model is ${diffPercent}% MORE bearish than market${colors.reset}`);
  }
  
  // Current Price Direction (vs Opening/Strike Price)
  console.log(`│`);
  console.log(`│ ${colors.bright}Current Price Direction:${colors.reset}`);
  // Reuse currentPrice from Module 1 section (already declared above at line 237)
  // Reuse strikePrice from prediction section (already declared above at line 317)
  
  if (currentPrice && strikePrice) {
    const priceDiff = currentPrice - strikePrice;
    const priceDiffPercent = ((priceDiff / strikePrice) * 100).toFixed(2);
    const direction = priceDiff >= 0 ? 'UP' : 'DOWN';
    const directionColor = priceDiff >= 0 ? colors.green : colors.red;
    
    console.log(`│   Current BTC Price: $${currentPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    console.log(`│   Strike/Opening Price: $${strikePrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    console.log(`│   Direction: ${directionColor}${direction}${colors.reset} ${priceDiff >= 0 ? '+' : ''}$${Math.abs(priceDiff).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${priceDiff >= 0 ? '+' : ''}${priceDiffPercent}%)`);
  } else if (currentPrice) {
    console.log(`│   Current BTC Price: $${currentPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    console.log(`│   ${colors.yellow}Strike price not available${colors.reset}`);
  } else {
    console.log(`│   ${colors.yellow}Price data not available${colors.reset}`);
  }
  
  // Time Remaining
  console.log(`│`);
  console.log(`│ ${colors.bright}Time Remaining:${colors.reset}`);
  if (currentMarket) {
    let timeRemainingStr = 'N/A';
    if (currentMarket.timeRemaining && !currentMarket.timeRemaining.expired) {
      timeRemainingStr = currentMarket.timeRemaining.formatted;
    } else if (currentMarket.endDate) {
      const endDate = new Date(currentMarket.endDate);
      const now = Date.now();
      const remaining = endDate.getTime() - now;
      if (remaining > 0) {
        const hours = Math.floor(remaining / (1000 * 60 * 60));
        const minutes = Math.floor((remaining % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((remaining % (1000 * 60)) / 1000);
        timeRemainingStr = `${hours}h ${minutes}m ${seconds}s`;
      } else {
        timeRemainingStr = `${colors.red}EXPIRED${colors.reset}`;
      }
    }
    console.log(`│   ${timeRemainingStr}`);
  } else {
    console.log(`│   ${colors.yellow}Market data not available${colors.reset}`);
  }
  
  // Market URL
  console.log(`│`);
  console.log(`│ ${colors.bright}Market URL:${colors.reset}`);
  if (currentMarket && currentMarket.slug) {
    const marketUrl = `https://polymarket.com/event/${currentMarket.slug}`;
    console.log(`│   ${colors.cyan}${marketUrl}${colors.reset}`);
  } else {
    console.log(`│   ${colors.yellow}URL not available${colors.reset}`);
  }
  
  // Current Market Prices (Buy/Sell)
  console.log(`│`);
  console.log(`│ ${colors.bright}Current Market Prices:${colors.reset}`);
  
  // Try multiple data structure formats
  const bestBidAskUp = currentMarket?.bestBidAskUp || currentMarket?.bestBidAsk?.up;
  const bestBidAskDown = currentMarket?.bestBidAskDown || currentMarket?.bestBidAsk?.down;
  
  if (bestBidAskUp && bestBidAskUp.bid !== null && bestBidAskUp.bid !== undefined && 
      bestBidAskUp.ask !== null && bestBidAskUp.ask !== undefined) {
    const buyUpPrice = bestBidAskUp.ask; // To buy UP, pay ask price
    const sellUpPrice = bestBidAskUp.bid; // To sell UP, get bid price
    
    console.log(`│   ${colors.green}BUY UP:${colors.reset}   ${buyUpPrice.toFixed(4)} (ask)`);
    console.log(`│   ${colors.red}SELL UP:${colors.reset}  ${sellUpPrice.toFixed(4)} (bid)`);
  } else {
    console.log(`│   ${colors.yellow}UP prices: Not available${colors.reset}`);
  }
  
  if (bestBidAskDown && bestBidAskDown.bid !== null && bestBidAskDown.bid !== undefined && 
      bestBidAskDown.ask !== null && bestBidAskDown.ask !== undefined) {
    const buyDownPrice = bestBidAskDown.ask; // To buy DOWN, pay ask price
    const sellDownPrice = bestBidAskDown.bid; // To sell DOWN, get bid price
    
    console.log(`│   ${colors.green}BUY DOWN:${colors.reset} ${buyDownPrice.toFixed(4)} (ask)`);
    console.log(`│   ${colors.red}SELL DOWN:${colors.reset} ${sellDownPrice.toFixed(4)} (bid)`);
  } else {
    console.log(`│   ${colors.yellow}DOWN prices: Not available${colors.reset}`);
  }
  
  // Action recommendation (moved to bottom)
  console.log(`│`);
  console.log(`│ ${colors.bright}Action Recommendation:${colors.reset}`);
  let actionColor = colors.yellow;
  if (edge.action === 'BUY_UP') actionColor = colors.green;
  else if (edge.action === 'BUY_DOWN') actionColor = colors.green;
  else if (edge.action === 'NO_TRADE') actionColor = colors.yellow;
  
  console.log(`│   Action: ${actionColor}${edge.action}${colors.reset}`);
  console.log(`│   Reason: ${edge.reason}`);
  
  console.log(`${colors.bright}${colors.cyan}└──────────────────────────────────────────────────────────────────────┘${colors.reset}\n`);

  // === Summary ===
  console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.cyan}Last Updated: ${formatTime(Date.now())} | Updates every 5 seconds${colors.reset}`);
  if (currentMarket && currentMarket.endDate) {
    const endTime = new Date(currentMarket.endDate).getTime();
    const remaining = endTime - Date.now();
    if (remaining > 0) {
      const minsRemaining = Math.floor(remaining / 60000);
      const secsRemaining = Math.floor((remaining % 60000) / 1000);
      console.log(`${colors.cyan}Market expires in: ${minsRemaining}m ${secsRemaining}s (auto-switch enabled)${colors.reset}`);
    } else {
      console.log(`${colors.yellow}Market expired - switching to next market...${colors.reset}`);
    }
  }
  console.log(`${colors.cyan}Press Ctrl+C to stop${colors.reset}\n`);
}

/**
 * Fetch Polymarket odds for current market
 * Uses the same approach as live_market_monitor_interactive.js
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

    // Get fresh market data (same approach as LiveMarketMonitor)
    const marketData = await getMarketData(currentMarket);
    if (!marketData) {
      return;
    }

    // Try to get fresh odds using token IDs (same approach as LiveMarketMonitor)
    let freshOdds = null;
    if (marketData.upTokenId && marketData.downTokenId) {
      try {
        // Check if we have actual token IDs (long numbers) or just indices
        const hasActualTokenIds = marketData.upTokenId.toString().length > 10 && 
                                  marketData.downTokenId.toString().length > 10;
        
        if (hasActualTokenIds) {
          // Use actual token IDs to get fresh odds from CLOB REST API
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
  console.log(`${colors.bright}${colors.cyan}Starting Module 2 Sandbox Test...${colors.reset}\n`);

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

    // Step 3: Initialize Module 3 (Polymarket Market)
    console.log(`${colors.yellow}[3/4] Initializing Module 3: Selecting market timeframe...${colors.reset}\n`);
    
    // Prompt user for timeframe selection
    selectedTimeframe = await promptTimeframe();
    console.log(`\n${colors.green}Selected timeframe: ${selectedTimeframe}${colors.reset}\n`);
    
    // Find latest market for selected timeframe
    currentMarket = await findLatestMarketForTimeframe(selectedTimeframe);
    if (currentMarket) {
      console.log(`${colors.green}✓ Market ready: ${currentMarket.question || currentMarket.slug}${colors.reset}\n`);
    } else {
      console.log(`${colors.yellow}⚠ No market found for ${selectedTimeframe} - will retry periodically${colors.reset}\n`);
    }

    // Step 4: Start live analysis loop
    console.log(`${colors.yellow}[4/4] Starting live analysis loop...${colors.reset}\n`);
    console.log(`${colors.cyan}Module 2 will analyze data every 5 seconds...${colors.reset}\n`);
    
    // Initial display
    displayAnalysis();

    // Update Polymarket odds every 5 seconds
    updatePolymarketOdds();
    
    // Update display every 5 seconds
    updateInterval = setInterval(async () => {
      // Check if market has expired and switch if needed
      await checkMarketExpiration();
      
      // Update Polymarket odds periodically
      if (Math.random() < 0.3) { // 30% chance each iteration to update odds
        await updatePolymarketOdds();
      }
      displayAnalysis();
    }, 5000);

    // Handle graceful shutdown
    process.on('SIGINT', () => {
      console.log(`\n${colors.yellow}Shutting down...${colors.reset}`);
      if (updateInterval) clearInterval(updateInterval);
      binanceWS.disconnect();
      console.log(`${colors.green}Sandbox test completed!${colors.reset}\n`);
      process.exit(0);
    });

  } catch (error) {
    console.error(`${colors.red}Error during sandbox test:${colors.reset}`, error.message);
    console.error(error.stack);
    if (updateInterval) clearInterval(updateInterval);
    binanceWS.disconnect();
    process.exit(1);
  }
}

// Run the sandbox if executed directly
if (require.main === module) {
  runSandbox();
}

module.exports = { runSandbox, displayAnalysis };

