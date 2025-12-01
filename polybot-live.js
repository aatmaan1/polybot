#!/usr/bin/env node
/**
 * POLYBOT LIVE - Final Integrated Trading Bot
 * 
 * Based on test_run_bot.js analysis (proven to work correctly)
 * + polybot-trader.js execution (CLOB trading & redemption)
 * 
 * Features:
 * - Paper trade mode (analysis only, no real trades)
 * - Live trade mode (executes real trades)
 * - Correct opening price scraping (Chainlink via web scraper)
 * - Live odds from token IDs
 * - Auto market switching when expired
 * - Auto redemption when markets settle
 * 
 * Usage: node polybot-live.js
 *    or: npm run live
 *    or: npm run bot
 */

const readline = require('readline');
const binanceWS = require('./src/data/binance_ws');
const binanceREST = require('./src/data/binance_rest');
const state = require('./src/data/state');
const { predict } = require('./src/model/prediction');
const { processEdge } = require('./src/bot/strategy');
const { findMarketsByTimeframe, getMarketData } = require('./src/polymarket/market_monitor');
const { getLiveOddsFromTokenIds } = require('./src/polymarket/odds');
const { scrapePriceToBeat } = require('./src/polymarket/web_scraper');
const { getMarketBySlug } = require('./src/polymarket/gamma');
const { formatTime } = require('./src/utils/time');
const { clearEdgeHistory } = require('./src/model/edge');
const polybotTrader = require('./src/bot/polybot-trader');
const LiveMarketMonitor = require('./src/polymarket/live_monitor');
const { ethers } = require('ethers');

// USDC.e contract on Polygon
const USDC_E_CONTRACT = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174';
const ERC20_ABI = ['function balanceOf(address) view returns (uint256)'];

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  magenta: '\x1b[35m'
};

// Bot state
let currentMarket = null;
let updateInterval = null;
let selectedTimeframe = null;
let isRunning = false;
let tradingEnabled = false;
let lastTradeTime = 0;
const TRADE_COOLDOWN_MS = 15000; // 15 seconds between trades
const MIN_EDGE_THRESHOLD = 0.05; // 5% minimum edge to trade

// Trade tracking
let recentTrades = [];
const MAX_RECENT_TRADES = 5;

// P&L Tracking - based on ACTUAL on-chain values
let startingPortfolioValue = null;  // Total portfolio at session start (USDC + tokens)
let startingUSDCBalance = null;     // USDC at session start
let startingTokenValue = null;      // Token value at session start
let currentUSDCBalance = null;
let currentTokenBalances = { UP: 0, DOWN: 0 };
let currentTokenValues = { UP: 0, DOWN: 0 };
let totalPnL = 0;
let sessionStartTime = null;

// Track actual money spent on trades (for accurate cost basis)
let totalUSDCSpent = 0;  // Cumulative USDC spent on buys this session
let totalUSDCReceived = 0;  // Cumulative USDC received from sells this session

// Live market monitor for accurate opening price
let liveMarketMonitor = null;

// Track previous markets for redemption checking
let previousMarketsToRedeem = [];  // Markets that expired and might have winnings
let lastRedemptionCheck = 0;
const REDEMPTION_CHECK_INTERVAL = 30000;  // Check every 30 seconds

/**
 * Get current wallet status (USDC + token balances)
 */
async function getWalletStatus() {
  try {
    if (!polybotTrader.wallet || !polybotTrader.provider) return null;
    
    // Get USDC.e balance
    const usdcContract = new ethers.Contract(USDC_E_CONTRACT, ERC20_ABI, polybotTrader.provider);
    const usdcBalance = await usdcContract.balanceOf(polybotTrader.wallet.address);
    currentUSDCBalance = parseFloat(ethers.formatUnits(usdcBalance, 6));
    
    // Get token balances if market is set
    if (currentMarket?.upTokenId && currentMarket?.downTokenId) {
      try {
        const balances = await polybotTrader.getBalances();
        currentTokenBalances = balances;
        
        // Calculate token values based on current odds
        const upOdds = currentMarket?.oddsUp ?? 0.5;
        const downOdds = currentMarket?.oddsDown ?? 0.5;
        
        // Use bid price for realistic exit value
        const upBid = currentMarket?.bestBidAskUp?.bid ?? upOdds;
        const downBid = currentMarket?.bestBidAskDown?.bid ?? downOdds;
        
        currentTokenValues = {
          UP: balances.UP * upBid,
          DOWN: balances.DOWN * downBid
        };
      } catch (e) {
        // Silently fail
      }
    }
    
    // Calculate total portfolio value
    const totalTokenValue = currentTokenValues.UP + currentTokenValues.DOWN;
    const totalPortfolioValue = currentUSDCBalance + totalTokenValue;
    
    // Calculate exposure
    const exposurePercent = totalPortfolioValue > 0 ? (totalTokenValue / totalPortfolioValue) * 100 : 0;
    const maxExposurePercent = 25; // 25% max
    const availableExposure = Math.max(0, (totalPortfolioValue * 0.25) - totalTokenValue);
    
    // Calculate ACTUAL P&L based on full portfolio value (not just USDC)
    // P&L = Current Portfolio Value - Starting Portfolio Value
    if (startingPortfolioValue !== null) {
      totalPnL = totalPortfolioValue - startingPortfolioValue;
    }
    
    // Also calculate USDC change (how much cash we've spent/received)
    const usdcChange = startingUSDCBalance !== null ? currentUSDCBalance - startingUSDCBalance : 0;
    
    return {
      usdc: currentUSDCBalance,
      tokens: currentTokenBalances,
      tokenValues: currentTokenValues,
      totalTokenValue,
      totalPortfolioValue,
      exposure: totalTokenValue,
      exposurePercent,
      maxExposurePercent,
      availableExposure,
      // Actual P&L based on full portfolio
      pnl: totalPnL,
      pnlPercent: startingPortfolioValue > 0 ? (totalPnL / startingPortfolioValue) * 100 : 0,
      // Additional metrics for transparency
      startingPortfolioValue,
      usdcChange,
      startingUSDC: startingUSDCBalance,
      startingTokenValue
    };
  } catch (error) {
    return null;
  }
}

/**
 * Prompt user to select trading mode
 */
function promptTradingMode() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  return new Promise((resolve) => {
    console.log(`\n${colors.bright}${colors.cyan}╔═══════════════════════════════════════════════════════════════════════╗${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}                    ${colors.bright}TRADING MODE SELECTION${colors.reset}                          ${colors.bright}${colors.cyan}║${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}╚═══════════════════════════════════════════════════════════════════════╝${colors.reset}\n`);
    
    console.log(`  ${colors.yellow}1.${colors.reset} 📊 ${colors.bright}Paper Trading${colors.reset} (Analysis Only - No Real Trades)`);
    console.log(`     • Watch market analysis in real-time`);
    console.log(`     • Signals are logged but not executed`);
    console.log(`     • Perfect for testing strategies\n`);
    
    console.log(`  ${colors.red}2.${colors.reset} 💰 ${colors.bright}Live Trading${colors.reset} (Execute Real Trades)`);
    console.log(`     • Real money trades on Polymarket`);
    console.log(`     • Auto-executes buy/sell signals`);
    console.log(`     • Auto-redeems winning positions\n`);
    
    console.log(`${colors.yellow}  ⚠️  WARNING: Live trading uses real funds!${colors.reset}\n`);

    rl.question(`  Select mode (${colors.yellow}1${colors.reset}/${colors.red}2${colors.reset}): `, (answer) => {
      rl.close();
      const enabled = answer.trim() === '2';
      
      if (enabled) {
        console.log(`\n  ${colors.red}${colors.bright}⚡ LIVE TRADING ENABLED${colors.reset}`);
        console.log(`  ${colors.red}Real trades will be executed!${colors.reset}\n`);
      } else {
        console.log(`\n  ${colors.green}${colors.bright}📊 PAPER TRADING MODE${colors.reset}`);
        console.log(`  ${colors.green}Analysis only - no real trades${colors.reset}\n`);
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
    console.log(`${colors.bright}${colors.cyan}╔═══════════════════════════════════════════════════════════════════════╗${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}                    ${colors.bright}SELECT MARKET TIMEFRAME${colors.reset}                         ${colors.bright}${colors.cyan}║${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}╚═══════════════════════════════════════════════════════════════════════╝${colors.reset}\n`);
    
    console.log(`  ${colors.cyan}1.${colors.reset} ⚡ 15 minutes  ${colors.dim}(Fast-paced, high frequency)${colors.reset}`);
    console.log(`  ${colors.cyan}2.${colors.reset} 🕐 1 hour      ${colors.dim}(Medium frequency)${colors.reset}`);
    console.log(`  ${colors.cyan}3.${colors.reset} 🕓 4 hours     ${colors.dim}(Lower frequency)${colors.reset}`);
    console.log(`  ${colors.cyan}4.${colors.reset} 📅 Daily       ${colors.dim}(End of day markets)${colors.reset}`);
    console.log(`  ${colors.cyan}5.${colors.reset} 📆 Weekly      ${colors.dim}(Weekly resolution)${colors.reset}`);
    console.log(`  ${colors.cyan}6.${colors.reset} 🗓️  Monthly     ${colors.dim}(Monthly resolution)${colors.reset}\n`);

    rl.question(`  Select timeframe (1-6): `, (answer) => {
      rl.close();
      const timeframes = {
        '1': '15m',
        '2': '1h',
        '3': '4h',
        '4': 'daily',
        '5': 'weekly',
        '6': 'monthly'
      };
      const selected = timeframes[answer.trim()] || '15m';
      console.log(`\n  ${colors.green}✓ Selected: ${colors.bright}${selected}${colors.reset}\n`);
      resolve(selected);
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
  return endTime <= Date.now();
}

/**
 * Find and setup market with comprehensive data
 */
async function findAndSetupMarket(timeframe, excludeMarketId = null) {
  console.log(`\n${colors.cyan}🔍 Finding ${timeframe} markets...${colors.reset}`);
  
  const markets = await findMarketsByTimeframe(timeframe);
  
  if (!markets || markets.length === 0) {
    console.log(`${colors.red}✗ No ${timeframe} markets found${colors.reset}`);
    return null;
  }
  
  // Filter out excluded market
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
  
  // Get the first (earliest closing) market
  const latestMarket = availableMarkets[0];
  console.log(`${colors.green}✓ Found: ${latestMarket.question || latestMarket.slug}${colors.reset}`);
  
  // STEP 1: Get market by slug to ensure we have actual token IDs (like LiveMarketMonitor does)
  let resolvedMarket = latestMarket;
  let actualTokenIds = null;
  
  if (latestMarket.slug) {
    console.log(`${colors.dim}  Resolving market via getMarketBySlug...${colors.reset}`);
    try {
      const marketWithTokenIds = await getMarketBySlug(latestMarket.slug);
      if (marketWithTokenIds && marketWithTokenIds.upTokenId && marketWithTokenIds.downTokenId) {
        actualTokenIds = {
          upTokenId: marketWithTokenIds.upTokenId,
          downTokenId: marketWithTokenIds.downTokenId
        };
        resolvedMarket = { ...latestMarket, ...marketWithTokenIds };
        console.log(`${colors.green}  ✓ Token IDs resolved${colors.reset}`);
      }
    } catch (error) {
      console.log(`${colors.dim}  Could not resolve via slug: ${error.message}${colors.reset}`);
    }
  }
  
  // STEP 2: Get comprehensive market data
  const marketData = await getMarketData(resolvedMarket);
  if (!marketData) {
    console.log(`${colors.yellow}⚠ Could not fetch comprehensive market data${colors.reset}`);
    return {
      ...latestMarket,
      marketId: latestMarket.id || latestMarket.conditionId || latestMarket.condition_id
    };
  }
  
  // Override token IDs with actual ones if we got them from getMarketBySlug
  if (actualTokenIds) {
    marketData.upTokenId = actualTokenIds.upTokenId;
    marketData.downTokenId = actualTokenIds.downTokenId;
  }
  
  // STEP 3: Get opening price (price to beat) via web scraping - using exact same logic as LiveMarketMonitor
  let openingPrice = null;
  let strikePrice = marketData.strikePrice;
  const slug = marketData.slug || latestMarket.slug;
  
  if (slug) {
    // Check for BTC market patterns (same as LiveMarketMonitor)
    const isBTCMarket = slug.includes('btc-updown-15m-') || 
                        slug.includes('btc-updown-1h-') ||
                        slug.includes('btc-updown-4h-') ||
                        slug.includes('bitcoin-up-or-down');
    
    if (isBTCMarket) {
      console.log(`${colors.dim}  Scraping opening price from ${slug}...${colors.reset}`);
      try {
        const webScrapedPrice = await scrapePriceToBeat(slug);
        if (webScrapedPrice) {
          openingPrice = webScrapedPrice;
          strikePrice = webScrapedPrice;
          console.log(`${colors.green}  ✓ Opening price: $${openingPrice.toLocaleString()} (Chainlink)${colors.reset}`);
        } else {
          console.log(`${colors.yellow}  ⚠ Could not extract opening price from page${colors.reset}`);
        }
      } catch (error) {
        console.log(`${colors.dim}  Could not scrape price: ${error.message}${colors.reset}`);
      }
    } else {
      console.log(`${colors.dim}  Slug pattern not recognized for price scraping: ${slug}${colors.reset}`);
    }
  }
  
  // STEP 4: Get fresh odds from token IDs
  let freshOdds = null;
  const upTokenId = marketData.upTokenId;
  const downTokenId = marketData.downTokenId;
  
  if (upTokenId && downTokenId) {
    const hasActualTokenIds = upTokenId.toString().length > 10 && 
                              downTokenId.toString().length > 10;
    
    if (hasActualTokenIds) {
      console.log(`${colors.dim}  Fetching live odds from CLOB...${colors.reset}`);
      try {
        freshOdds = await getLiveOddsFromTokenIds(upTokenId, downTokenId);
        if (freshOdds?.odds?.up !== null) {
          console.log(`${colors.green}  ✓ UP: ${(freshOdds.odds.up * 100).toFixed(1)}% | DOWN: ${(freshOdds.odds.down * 100).toFixed(1)}%${colors.reset}`);
        }
      } catch (error) {
        console.log(`${colors.dim}  Could not fetch odds: ${error.message}${colors.reset}`);
      }
    } else {
      console.log(`${colors.yellow}  ⚠ Token IDs appear to be indices, not actual IDs${colors.reset}`);
    }
  }
  
  const oddsUp = freshOdds?.odds?.up ?? marketData.odds?.up ?? null;
  const oddsDown = freshOdds?.odds?.down ?? marketData.odds?.down ?? null;
  
  // Display time remaining
  if (marketData.endDate) {
    const endTime = new Date(marketData.endDate).getTime();
    const remaining = endTime - Date.now();
    if (remaining > 0) {
      const minutes = Math.floor(remaining / 60000);
      console.log(`${colors.dim}  Time remaining: ${minutes} minutes${colors.reset}`);
    }
  }
  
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
}

/**
 * Update market odds (called each loop iteration)
 */
async function updateMarketOdds() {
  if (!currentMarket || !selectedTimeframe) {
    return;
  }

  try {
    const marketData = await getMarketData(currentMarket);
    if (!marketData) return;

    // Get opening price if we don't have it - use same logic as findAndSetupMarket
    let openingPrice = currentMarket?.openingPrice?.openPrice || null;
    let strikePrice = currentMarket?.strikePrice || marketData.strikePrice;
    const slug = marketData.slug || currentMarket.slug;
    
    if (!openingPrice && slug) {
      // Check for BTC market patterns (same as LiveMarketMonitor)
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

    // Get fresh odds - use resolved token IDs from currentMarket if available
    let freshOdds = null;
    const upTokenId = currentMarket.upTokenId || marketData.upTokenId;
    const downTokenId = currentMarket.downTokenId || marketData.downTokenId;
    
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
      
      // Preserve resolved token IDs
      if (upTokenId && upTokenId.toString().length > 10) {
        currentMarket.upTokenId = upTokenId;
      } else if (marketData.upTokenId) {
        currentMarket.upTokenId = marketData.upTokenId;
      }
      
      if (downTokenId && downTokenId.toString().length > 10) {
        currentMarket.downTokenId = downTokenId;
      } else if (marketData.downTokenId) {
        currentMarket.downTokenId = marketData.downTokenId;
      }
      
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
    // Silently fail
  }
}

/**
 * Check and redeem winnings from previous markets
 */
async function checkAndRedeemPreviousMarkets() {
  if (!tradingEnabled || previousMarketsToRedeem.length === 0) return;
  
  const now = Date.now();
  if (now - lastRedemptionCheck < REDEMPTION_CHECK_INTERVAL) return;
  lastRedemptionCheck = now;
  
  console.log(`${colors.dim}[Redemption] Checking ${previousMarketsToRedeem.length} previous market(s)...${colors.reset}`);
  
  const stillPending = [];
  
  for (const market of previousMarketsToRedeem) {
    try {
      // Temporarily set the market in trader to check/redeem
      await polybotTrader.setMarket(market.timeframe, market.slug);
      
      const result = await polybotTrader.redeem();
      
      if (result?.success) {
        console.log(`${colors.green}✅ Redeemed from ${market.slug}: ${result.amount} ${result.winner} tokens${colors.reset}`);
        console.log(`${colors.dim}   TX: ${result.txHash}${colors.reset}`);
        // Don't add to stillPending - successfully redeemed
      } else if (result?.reason === 'not_settled') {
        // Market not settled yet, keep checking
        stillPending.push(market);
      } else if (result?.reason === 'no_balance') {
        // No tokens to redeem, remove from list
        console.log(`${colors.dim}[Redemption] ${market.slug}: No tokens to redeem${colors.reset}`);
      } else {
        // Other reasons, keep for a while then drop
        if (!market.checkCount) market.checkCount = 0;
        market.checkCount++;
        
        if (market.checkCount < 20) {  // Keep checking for ~10 minutes
          stillPending.push(market);
        } else {
          console.log(`${colors.dim}[Redemption] Dropping ${market.slug} after max checks${colors.reset}`);
        }
      }
    } catch (error) {
      console.log(`${colors.dim}[Redemption] Error checking ${market.slug}: ${error.message}${colors.reset}`);
      // Keep in list to retry
      if (!market.checkCount) market.checkCount = 0;
      market.checkCount++;
      if (market.checkCount < 20) {
        stillPending.push(market);
      }
    }
  }
  
  previousMarketsToRedeem = stillPending;
  
  // Restore current market in trader
  if (currentMarket?.slug) {
    try {
      await polybotTrader.setMarket(selectedTimeframe, currentMarket.slug);
    } catch (error) {
      // Silently fail
    }
  }
}

/**
 * Switch to next market when current expires
 */
async function switchToNextMarket() {
  if (!selectedTimeframe) return false;
  
  console.log(`\n${colors.bright}${colors.yellow}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bright}${colors.yellow}  🔄 MARKET EXPIRED - SWITCHING${colors.reset}`);
  console.log(`${colors.bright}${colors.yellow}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  // Save current market to redemption tracking list
  if (tradingEnabled && currentMarket?.slug && currentMarket?.conditionId) {
    const marketToTrack = {
      slug: currentMarket.slug,
      conditionId: currentMarket.conditionId,
      timeframe: selectedTimeframe,
      expiredAt: Date.now(),
      checkCount: 0
    };
    
    // Avoid duplicates
    const alreadyTracked = previousMarketsToRedeem.some(m => m.slug === currentMarket.slug);
    if (!alreadyTracked) {
      previousMarketsToRedeem.push(marketToTrack);
      console.log(`${colors.cyan}📋 Added ${currentMarket.slug} to redemption watch list${colors.reset}`);
    }
  }
  
  // Try to redeem any tokens from expired market immediately
  if (tradingEnabled && currentMarket?.slug) {
    console.log(`${colors.cyan}🔔 Checking for tokens to redeem...${colors.reset}`);
    try {
      const result = await polybotTrader.redeem();
      if (result?.success) {
        console.log(`${colors.green}✅ Redeemed ${result.amount} ${result.winner} tokens!${colors.reset}`);
        console.log(`${colors.dim}   TX: ${result.txHash}${colors.reset}`);
        // Remove from tracking since we redeemed
        previousMarketsToRedeem = previousMarketsToRedeem.filter(m => m.slug !== currentMarket.slug);
      } else if (result?.reason === 'not_settled') {
        console.log(`${colors.dim}   Market not yet settled, will check again later${colors.reset}`);
      }
    } catch (error) {
      console.log(`${colors.dim}   Redemption check: ${error.message}${colors.reset}`);
    }
  }
  
  const currentMarketId = currentMarket?.marketId || currentMarket?.id;
  const nextMarket = await findAndSetupMarket(selectedTimeframe, currentMarketId);
  
  if (nextMarket) {
    currentMarket = nextMarket;
    clearEdgeHistory();
    
    // Set market in trader
    if (tradingEnabled) {
      try {
        await polybotTrader.setMarket(selectedTimeframe, nextMarket.slug);
      } catch (error) {
        console.log(`${colors.dim}   Could not set market in trader: ${error.message}${colors.reset}`);
      }
    }
    
    console.log(`${colors.green}✓ Switched to next market${colors.reset}\n`);
    return true;
  }
  
  console.log(`${colors.red}✗ No more markets available${colors.reset}`);
  return false;
}

/**
 * Execute trade based on signal
 */
async function executeTrade(edge) {
  const now = Date.now();
  
  // Check cooldown
  if (now - lastTradeTime < TRADE_COOLDOWN_MS) {
    return null;
  }
  
  // Only execute BUY signals that are stable
  if (edge.action !== 'BUY_UP' && edge.action !== 'BUY_DOWN') return null;
  if (!edge.stable) return null;
  
  // Check minimum edge
  const edgeValue = edge.action === 'BUY_UP' ? edge.edgeUp : edge.edgeDown;
  if (edgeValue < MIN_EDGE_THRESHOLD) return null;
  
  const direction = edge.action === 'BUY_UP' ? 'UP' : 'DOWN';
  
  try {
    console.log(`\n${colors.yellow}🔔 Executing ${edge.action}...${colors.reset}`);
    console.log(`   Reason: ${edge.reason}`);
    console.log(`   Edge: ${(edgeValue * 100).toFixed(1)}%`);
    
    // Use polybot-trader for execution
    const result = await polybotTrader.executeSignal(direction, 'BUY', 5);
    
    if (result?.success) {
      // Check if the order actually FILLED (on-chain verified)
      if (result.filled) {
        // Calculate actual USD value of this trade
        const actualUSDValue = result.size * result.price;
        
        console.log(`${colors.green}✅ Trade FILLED (verified on-chain)!${colors.reset}`);
        console.log(`   Size: ${result.size?.toFixed(2)} tokens @ $${result.price?.toFixed(4)}`);
        console.log(`   ${colors.bright}Value: $${actualUSDValue.toFixed(2)} USD${colors.reset}`);
        console.log(`   Order ID: ${result.orderId || 'N/A'}`);
        console.log(`   Balance: ${result.balanceBefore?.toFixed(2)} → ${result.balanceAfter?.toFixed(2)} ${direction}`);
        
        // Track actual USDC spent for P&L calculation
        totalUSDCSpent += actualUSDValue;
        
        lastTradeTime = now;
        
        // Only track as a real trade if FILLED
        recentTrades.unshift({
          timestamp: now,
          direction,
          action: 'BUY',
          size: result.size,
          price: result.price,
          usdValue: actualUSDValue,  // Track actual USD spent
          orderId: result.orderId,
          edge: edgeValue,
          reason: edge.reason,
          status: 'FILLED',
          verified: true
        });
        
        if (recentTrades.length > MAX_RECENT_TRADES) {
          recentTrades.pop();
        }
        
        return result;
      } else {
        // Order submitted but NOT filled - don't count as position
        console.log(`${colors.yellow}⚠️ Order SUBMITTED but NOT FILLED${colors.reset}`);
        console.log(`   The order may be pending in the orderbook as a limit order`);
        console.log(`   Order ID: ${result.orderId || 'N/A'}`);
        console.log(`   ${colors.dim}Will NOT be tracked as a position until filled${colors.reset}`);
        
        // Don't update lastTradeTime - allow retry
        return null;
      }
    }
  } catch (error) {
    console.log(`${colors.red}❌ Trade failed: ${error.message}${colors.reset}`);
  }
  
  return null;
}

/**
 * Main trading loop
 */
async function tradingLoop() {
  if (!isRunning) return;
  
  try {
    // Check market expiration
    if (isMarketExpired(currentMarket)) {
      await switchToNextMarket();
      return;
    }
    
    // Periodically check for redemptions from previous markets
    if (tradingEnabled) {
      await checkAndRedeemPreviousMarkets();
    }
    
    // Update market odds
    await updateMarketOdds();
    
    // Get current price
    const currentPrice = state.getCurrentPrice();
    if (!currentPrice) return;
    
    // Get strike price
    const strikePrice = currentMarket?.openingPrice?.openPrice || currentMarket?.strikePrice;
    
    // Generate prediction
    const prediction = predict(strikePrice);
    if (!prediction?.pUp) return;
    
    const pmUp = currentMarket?.oddsUp ?? currentMarket?.pmUp ?? null;
    if (pmUp === null) return;
    
    // Calculate time remaining
    let timeRemainingMs = null;
    let marketDurationMs = null;
    if (currentMarket?.endDate && currentMarket?.startDate) {
      const endTime = new Date(currentMarket.endDate).getTime();
      const startTime = new Date(currentMarket.startDate).getTime();
      timeRemainingMs = endTime - Date.now();
      marketDurationMs = endTime - startTime;
    } else if (currentMarket?.endDate) {
      const endTime = new Date(currentMarket.endDate).getTime();
      timeRemainingMs = endTime - Date.now();
      const timeframeDurations = {
        '15m': 15 * 60 * 1000,
        '1h': 60 * 60 * 1000,
        '4h': 4 * 60 * 60 * 1000,
        'daily': 24 * 60 * 60 * 1000,
        'weekly': 7 * 24 * 60 * 60 * 1000
      };
      marketDurationMs = timeframeDurations[selectedTimeframe] || 15 * 60 * 1000;
    }
    
    // Get orderbook data
    const orderbookUp = currentMarket?.orderbooks?.up || null;
    const orderbookDown = currentMarket?.orderbooks?.down || null;
    
    // Process edge using strategy module
    const signal = processEdge(prediction, pmUp, {
      marketId: currentMarket?.marketId || currentMarket?.id,
      marketSlug: currentMarket?.slug || null,
      marketTimeframe: selectedTimeframe || null,
      currentPrice,
      strikePrice,
      timeRemainingMs,
      marketDurationMs,
      orderbookUp,
      orderbookDown
    });
    
    const edge = signal.edge;
    
    // Execute trade if enabled
    if (tradingEnabled && edge.stable && (edge.action === 'BUY_UP' || edge.action === 'BUY_DOWN')) {
      await executeTrade(edge);
    }
    
    // Update wallet status for P&L display
    const walletStatus = await getWalletStatus();
    
    // Display status
    displayStatus(edge, signal, walletStatus);
    
  } catch (error) {
    console.error(`${colors.red}Error in trading loop: ${error.message}${colors.reset}`);
  }
}

/**
 * Display status
 */
function displayStatus(edge, signal, walletStatus = null) {
  console.clear();
  
  const currentPrice = state.getCurrentPrice();
  const strikePrice = currentMarket?.openingPrice?.openPrice || currentMarket?.strikePrice;
  const pmUp = currentMarket?.oddsUp ?? currentMarket?.pmUp ?? 0.5;
  const pUp = edge.pUp || 0.5;
  
  // Header
  const modeText = tradingEnabled 
    ? `${colors.red}${colors.bright}LIVE TRADING${colors.reset}`
    : `${colors.green}${colors.bright}PAPER TRADING${colors.reset}`;
  
  console.log(`${colors.bright}${colors.cyan}╔═══════════════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}║${colors.reset}              ${colors.bright}🤖 POLYBOT LIVE${colors.reset} - ${modeText}                        ${colors.bright}${colors.cyan}║${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  
  // === PORTFOLIO P&L SECTION (only in live mode) ===
  if (tradingEnabled && walletStatus) {
    const pnlColor = walletStatus.pnl >= 0 ? colors.green : colors.red;
    const pnlSign = walletStatus.pnl >= 0 ? '+' : '';
    const sessionDuration = Math.floor((Date.now() - sessionStartTime) / 60000);
    
    // Exposure color based on how close to limit
    const exposurePercent = walletStatus.exposurePercent || 0;
    const exposureColor = exposurePercent >= 25 ? colors.red : exposurePercent >= 20 ? colors.yellow : colors.green;
    
    console.log(`${colors.bright}${colors.cyan}║${colors.reset} ${colors.bright}💰 PORTFOLIO${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}   USDC.e: ${colors.green}$${walletStatus.usdc?.toFixed(2) || '0.00'}${colors.reset}  │  Tokens: UP ${colors.green}${walletStatus.tokens?.UP?.toFixed(2) || '0'}${colors.reset} ($${walletStatus.tokenValues?.UP?.toFixed(2) || '0'}) / DOWN ${colors.red}${walletStatus.tokens?.DOWN?.toFixed(2) || '0'}${colors.reset} ($${walletStatus.tokenValues?.DOWN?.toFixed(2) || '0'})`);
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}   ${colors.bright}Total: $${walletStatus.totalPortfolioValue?.toFixed(2) || '0.00'}${colors.reset}  │  P&L: ${pnlColor}${pnlSign}$${walletStatus.pnl?.toFixed(2) || '0.00'}${colors.reset}  │  Exposure: ${exposureColor}${exposurePercent.toFixed(1)}%${colors.reset}/${walletStatus.maxExposurePercent || 25}%  │  ${sessionDuration}m`);
    
    // Show pending redemptions if any
    if (previousMarketsToRedeem.length > 0) {
      console.log(`${colors.bright}${colors.cyan}║${colors.reset}   ${colors.yellow}🔔 Pending redemptions: ${previousMarketsToRedeem.length} market(s) awaiting settlement${colors.reset}`);
    }
    
    console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  }
  
  // Market info
  const marketName = (currentMarket?.question || currentMarket?.slug || 'N/A').substring(0, 55);
  console.log(`${colors.bright}${colors.cyan}║${colors.reset} Market: ${colors.bright}${marketName}${colors.reset}`);
  
  // Time remaining
  let timeDisplay = 'N/A';
  if (currentMarket?.endDate) {
    const endTime = new Date(currentMarket.endDate).getTime();
    const remaining = endTime - Date.now();
    if (remaining > 0) {
      const mins = Math.floor(remaining / 60000);
      const secs = Math.floor((remaining % 60000) / 1000);
      const timeColor = mins < 2 ? colors.red : mins < 5 ? colors.yellow : colors.green;
      timeDisplay = `${timeColor}${mins}m ${secs}s${colors.reset}`;
    } else {
      timeDisplay = `${colors.red}EXPIRED${colors.reset}`;
    }
  }
  console.log(`${colors.bright}${colors.cyan}║${colors.reset} Time Remaining: ${timeDisplay}  │  Timeframe: ${colors.bright}${selectedTimeframe}${colors.reset}`);
  
  // Market URL
  if (currentMarket?.slug) {
    const marketUrl = `https://polymarket.com/event/${currentMarket.slug}`;
    console.log(`${colors.bright}${colors.cyan}║${colors.reset} 🔗 ${colors.dim}${marketUrl}${colors.reset}`);
  }
  
  console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  
  // Price info
  const priceDiff = currentPrice && strikePrice ? currentPrice - strikePrice : null;
  const priceDiffStr = priceDiff !== null 
    ? `${priceDiff >= 0 ? '+' : ''}$${Math.abs(priceDiff).toFixed(2)}`
    : 'N/A';
  const priceDiffColor = priceDiff !== null ? (priceDiff >= 0 ? colors.green : colors.red) : colors.reset;
  const currentWinning = priceDiff !== null ? (priceDiff >= 0 ? 'UP' : 'DOWN') : '?';
  
  console.log(`${colors.bright}${colors.cyan}║${colors.reset} BTC Price:     ${colors.bright}$${currentPrice?.toLocaleString() || 'N/A'}${colors.reset} ${priceDiffColor}${priceDiffStr}${colors.reset} ${colors.dim}(Currently: ${currentWinning})${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}║${colors.reset} Opening Price: ${colors.bright}$${strikePrice?.toLocaleString() || 'N/A'}${colors.reset} ${currentMarket?.openingPrice?.source ? colors.dim + '(' + currentMarket.openingPrice.source.substring(0, 30) + ')' + colors.reset : ''}`);
  
  console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  
  // Market odds
  const upPercent = (pmUp * 100).toFixed(1);
  const downPercent = ((1 - pmUp) * 100).toFixed(1);
  
  console.log(`${colors.bright}${colors.cyan}║${colors.reset} Market Odds: ${colors.green}UP ${upPercent}%${colors.reset} | ${colors.red}DOWN ${downPercent}%${colors.reset}`);
  
  // Best bid/ask if available
  const bestBidAskUp = currentMarket?.bestBidAskUp || currentMarket?.bestBidAsk?.up;
  const bestBidAskDown = currentMarket?.bestBidAskDown || currentMarket?.bestBidAsk?.down;
  
  if (bestBidAskUp && (bestBidAskUp.bid || bestBidAskUp.ask)) {
    const upBid = bestBidAskUp.bid !== null ? (bestBidAskUp.bid * 100).toFixed(2) : 'N/A';
    const upAsk = bestBidAskUp.ask !== null ? (bestBidAskUp.ask * 100).toFixed(2) : 'N/A';
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}   ${colors.green}UP${colors.reset}:   Bid ${upBid}% | Ask ${upAsk}%`);
  }
  if (bestBidAskDown && (bestBidAskDown.bid || bestBidAskDown.ask)) {
    const downBid = bestBidAskDown.bid !== null ? (bestBidAskDown.bid * 100).toFixed(2) : 'N/A';
    const downAsk = bestBidAskDown.ask !== null ? (bestBidAskDown.ask * 100).toFixed(2) : 'N/A';
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}   ${colors.red}DOWN${colors.reset}: Bid ${downBid}% | Ask ${downAsk}%`);
  }
  
  // Model vs Market
  const modelUpPercent = (pUp * 100).toFixed(1);
  const diff = pUp - pmUp;
  const diffColor = Math.abs(diff) < 0.02 ? colors.yellow : diff > 0 ? colors.green : colors.red;
  
  console.log(`${colors.bright}${colors.cyan}║${colors.reset} Model Probability: ${colors.bright}${modelUpPercent}% UP${colors.reset} | Edge: ${diffColor}${(diff * 100).toFixed(1)}%${colors.reset}`);
  
  console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
  
  // Trading signal
  let actionColor = colors.yellow;
  let actionIcon = '⏸';
  if (edge.action === 'BUY_UP') {
    actionColor = colors.green;
    actionIcon = '🟢';
  } else if (edge.action === 'BUY_DOWN') {
    actionColor = colors.red;
    actionIcon = '🔴';
  }
  
  const actionText = edge.action === 'BUY_UP' ? 'BUY UP' : edge.action === 'BUY_DOWN' ? 'BUY DOWN' : 'NO TRADE';
  const stabilityText = edge.stable ? '(CONFIRMED)' : '(waiting...)';
  
  console.log(`${colors.bright}${colors.cyan}║${colors.reset} ${actionIcon} Signal: ${actionColor}${colors.bright}${actionText}${colors.reset} ${stabilityText}`);
  
  if (edge.reason) {
    const shortReason = edge.reason.length > 65 ? edge.reason.substring(0, 62) + '...' : edge.reason;
    console.log(`${colors.bright}${colors.cyan}║${colors.reset} ${colors.dim}${shortReason}${colors.reset}`);
  }
  
  console.log(`${colors.bright}${colors.cyan}╚═══════════════════════════════════════════════════════════════════════╝${colors.reset}`);
  
  // Recent trades (if any)
  if (recentTrades.length > 0) {
    console.log(`\n${colors.green}${colors.bright}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.green}${colors.bright}  ✅ RECENT TRADES${colors.reset}`);
    console.log(`${colors.green}${colors.bright}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    
    recentTrades.forEach((trade, idx) => {
      const timeAgo = Math.floor((Date.now() - trade.timestamp) / 1000);
      const timeStr = timeAgo < 60 ? `${timeAgo}s ago` : `${Math.floor(timeAgo / 60)}m ago`;
      const dirColor = trade.direction === 'UP' ? colors.green : colors.red;
      
      console.log(`  ${idx + 1}. ${dirColor}${trade.direction}${colors.reset} ${trade.size} @ $${trade.price?.toFixed(4) || '?'} (${timeStr})`);
      if (trade.orderId) {
        console.log(`     Order: ${colors.cyan}${trade.orderId}${colors.reset}`);
      }
    });
    
    console.log(`${colors.green}${colors.bright}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
  }
  
  // Performance tracking from signal
  if (signal && signal.text) {
    console.log(`\n${colors.magenta}${colors.bright}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.magenta}${colors.bright}  ANALYSIS & RECOMMENDATIONS${colors.reset}`);
    console.log(`${colors.magenta}${colors.bright}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    
    const lines = signal.text.split('\n');
    lines.forEach(line => {
      if (line.trim()) {
        console.log(`${colors.cyan}${line}${colors.reset}`);
      }
    });
    
    console.log(`${colors.magenta}${colors.bright}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
  }
  
  // Footer
  console.log(`\n${colors.dim}Last Updated: ${formatTime(Date.now())} | Updates every 5 seconds${colors.reset}`);
  console.log(`${colors.dim}Mode: ${tradingEnabled ? 'LIVE' : 'PAPER'} | Timeframe: ${selectedTimeframe} | Press Ctrl+C to stop${colors.reset}`);
}

/**
 * Main function
 */
async function main() {
  console.clear();
  console.log(`${colors.bright}${colors.cyan}`);
  console.log('╔═══════════════════════════════════════════════════════════════════════╗');
  console.log('║                                                                       ║');
  console.log('║    ██████╗  ██████╗ ██╗  ██╗   ██╗██████╗  ██████╗ ████████╗          ║');
  console.log('║    ██╔══██╗██╔═══██╗██║  ╚██╗ ██╔╝██╔══██╗██╔═══██╗╚══██╔══╝          ║');
  console.log('║    ██████╔╝██║   ██║██║   ╚████╔╝ ██████╔╝██║   ██║   ██║             ║');
  console.log('║    ██╔═══╝ ██║   ██║██║    ╚██╔╝  ██╔══██╗██║   ██║   ██║             ║');
  console.log('║    ██║     ╚██████╔╝███████╗██║   ██████╔╝╚██████╔╝   ██║             ║');
  console.log('║    ╚═╝      ╚═════╝ ╚══════╝╚═╝   ╚═════╝  ╚═════╝    ╚═╝             ║');
  console.log('║                                                                       ║');
  console.log('║               Unified Analytics + Trading Bot                         ║');
  console.log('║                                                                       ║');
  console.log('╚═══════════════════════════════════════════════════════════════════════╝');
  console.log(`${colors.reset}\n`);

  try {
    // Step 1: Initialize polybot trader
    console.log(`${colors.yellow}[1/6] Initializing trader...${colors.reset}`);
    await polybotTrader.initialize();
    console.log(`${colors.green}✓ Trader initialized${colors.reset}`);
    console.log(`${colors.dim}  Wallet: ${polybotTrader.wallet?.address}${colors.reset}`);
    
    // Record starting balance for P&L tracking
    sessionStartTime = Date.now();
    const usdcContract = new ethers.Contract(USDC_E_CONTRACT, ERC20_ABI, polybotTrader.provider);
    const usdcBalance = await usdcContract.balanceOf(polybotTrader.wallet.address);
    startingUSDCBalance = parseFloat(ethers.formatUnits(usdcBalance, 6));
    console.log(`${colors.green}  Starting USDC.e: $${startingUSDCBalance.toFixed(2)}${colors.reset}\n`);
    
    // Step 2: Initialize Binance data
    console.log(`${colors.yellow}[2/5] Fetching historical BTC data...${colors.reset}`);
    await binanceREST.coldStart();
    console.log(`${colors.green}✓ Historical data loaded${colors.reset}\n`);
    
    // Step 3: Connect WebSocket
    console.log(`${colors.yellow}[3/5] Connecting to Binance WebSocket...${colors.reset}`);
    binanceWS.connect();
    await new Promise(resolve => setTimeout(resolve, 3000));
    console.log(`${colors.green}✓ WebSocket connected${colors.reset}\n`);
    
    // Step 4: Select trading mode
    tradingEnabled = await promptTradingMode();
    
    // Step 5: Select timeframe and find market
    selectedTimeframe = await promptTimeframe();
    
    console.log(`${colors.yellow}Finding ${selectedTimeframe} market...${colors.reset}`);
    currentMarket = await findAndSetupMarket(selectedTimeframe);
    
    if (!currentMarket) {
      console.log(`${colors.red}✗ Could not find active market. Exiting.${colors.reset}`);
      process.exit(1);
    }
    
    // Set market in trader (for trading)
    if (tradingEnabled) {
      try {
        await polybotTrader.setMarket(selectedTimeframe, currentMarket.slug);
        
        // Now capture FULL starting portfolio value (USDC + any existing tokens)
        // This is the true baseline for P&L calculation
        console.log(`${colors.dim}  Calculating starting portfolio value...${colors.reset}`);
        
        const balances = await polybotTrader.getBalances();
        const upOdds = currentMarket?.oddsUp ?? 0.5;
        const downOdds = currentMarket?.oddsDown ?? 0.5;
        
        // Use mid price for fair initial valuation
        const upValue = balances.UP * upOdds;
        const downValue = balances.DOWN * downOdds;
        startingTokenValue = upValue + downValue;
        startingPortfolioValue = startingUSDCBalance + startingTokenValue;
        
        console.log(`${colors.green}  Starting Portfolio:${colors.reset}`);
        console.log(`${colors.dim}    USDC.e:  $${startingUSDCBalance.toFixed(2)}${colors.reset}`);
        if (balances.UP > 0 || balances.DOWN > 0) {
          console.log(`${colors.dim}    UP tokens: ${balances.UP.toFixed(2)} ($${upValue.toFixed(2)})${colors.reset}`);
          console.log(`${colors.dim}    DOWN tokens: ${balances.DOWN.toFixed(2)} ($${downValue.toFixed(2)})${colors.reset}`);
        }
        console.log(`${colors.green}    Total:   $${startingPortfolioValue.toFixed(2)}${colors.reset}\n`);
        
      } catch (error) {
        console.log(`${colors.yellow}⚠ Could not set market in trader: ${error.message}${colors.reset}`);
        // Fallback: use USDC only as starting value
        startingPortfolioValue = startingUSDCBalance;
        startingTokenValue = 0;
      }
    } else {
      // Paper trading - still capture starting portfolio for tracking
      startingPortfolioValue = startingUSDCBalance;
      startingTokenValue = 0;
    }
    
    // Display configuration
    console.log(`\n${colors.bright}${colors.cyan}╔═══════════════════════════════════════════════════════════════════════╗${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}║${colors.reset}                    ${colors.bright}CONFIGURATION${colors.reset}                                   ${colors.bright}${colors.cyan}║${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}╠═══════════════════════════════════════════════════════════════════════╣${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}║${colors.reset} Mode:       ${tradingEnabled ? colors.red + 'LIVE TRADING' : colors.green + 'PAPER TRADING'}${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}║${colors.reset} Timeframe:  ${colors.bright}${selectedTimeframe}${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}║${colors.reset} Market:     ${colors.bright}${currentMarket.question?.substring(0, 50) || currentMarket.slug}${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}║${colors.reset} Wallet:     ${colors.dim}${polybotTrader.wallet?.address || 'N/A'}${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}╚═══════════════════════════════════════════════════════════════════════╝${colors.reset}\n`);
    
    // Start the main loop
    console.log(`${colors.bright}${colors.green}🚀 Starting Polybot Live...${colors.reset}\n`);
    
    if (tradingEnabled) {
      console.log(`${colors.red}${colors.bright}⚠️  LIVE TRADING MODE - Real trades will be executed!${colors.reset}\n`);
    }
    
    isRunning = true;
    
    // Run first iteration immediately
    await tradingLoop();
    
    // Run analysis loop every 5 seconds
    updateInterval = setInterval(tradingLoop, 5000);
    
  } catch (error) {
    console.error(`${colors.red}${colors.bright}Fatal error:${colors.reset}`, error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGINT', async () => {
  console.log(`\n${colors.yellow}Shutting down...${colors.reset}`);
  isRunning = false;
  
  if (updateInterval) {
    clearInterval(updateInterval);
  }
  
  binanceWS.disconnect();
  
  // Show final P&L
  if (tradingEnabled) {
    const finalStatus = await getWalletStatus();
    if (finalStatus) {
      const pnlColor = finalStatus.pnl >= 0 ? colors.green : colors.red;
      const pnlSign = finalStatus.pnl >= 0 ? '+' : '';
      const sessionDuration = Math.floor((Date.now() - sessionStartTime) / 60000);
      
      // Count only filled trades
      const filledTrades = recentTrades.filter(t => t.status === 'FILLED');
      const totalTradeValue = filledTrades.reduce((sum, t) => sum + (t.usdValue || 0), 0);
      
      console.log(`\n${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
      console.log(`${colors.bright}${colors.cyan}  SESSION SUMMARY (ACTUAL ON-CHAIN VALUES)${colors.reset}`);
      console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
      console.log(`  Duration: ${sessionDuration} minutes`);
      console.log(`  `);
      console.log(`  ${colors.bright}Starting Portfolio:${colors.reset}`);
      console.log(`    USDC.e:        $${startingUSDCBalance?.toFixed(2) || '?'}`);
      console.log(`    Token Value:   $${startingTokenValue?.toFixed(2) || '0.00'}`);
      console.log(`    ${colors.bright}Total:         $${startingPortfolioValue?.toFixed(2) || '?'}${colors.reset}`);
      console.log(`  `);
      console.log(`  ${colors.bright}Final Portfolio:${colors.reset}`);
      console.log(`    USDC.e:        $${finalStatus.usdc?.toFixed(2) || '?'}`);
      console.log(`    Token Value:   $${finalStatus.totalTokenValue?.toFixed(2) || '0.00'}`);
      console.log(`    ${colors.bright}Total:         $${finalStatus.totalPortfolioValue?.toFixed(2) || '?'}${colors.reset}`);
      console.log(`  `);
      console.log(`  ${colors.bright}Trading Activity:${colors.reset}`);
      console.log(`    Trades filled: ${filledTrades.length}`);
      console.log(`    Total spent:   $${totalTradeValue.toFixed(2)}`);
      console.log(`  `);
      console.log(`  ${colors.bright}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
      console.log(`  ${colors.bright}SESSION P&L: ${pnlColor}${pnlSign}$${finalStatus.pnl?.toFixed(2) || '0.00'} (${pnlSign}${finalStatus.pnlPercent?.toFixed(2) || '0.00'}%)${colors.reset}`);
      console.log(`  ${colors.bright}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);
    }
    
    // Try to redeem any tokens before exiting
    console.log(`${colors.cyan}Checking for tokens to redeem...${colors.reset}`);
    try {
      const result = await polybotTrader.redeem();
      if (result?.success) {
        console.log(`${colors.green}✅ Redeemed ${result.amount} ${result.winner} tokens!${colors.reset}`);
      }
    } catch (e) {
      // Silently fail
    }
  }
  
  console.log(`${colors.green}Goodbye!${colors.reset}`);
  process.exit(0);
});

// Run if called directly
if (require.main === module) {
  main().catch(error => {
    console.error(`${colors.red}Fatal error:${colors.reset}`, error);
    process.exit(1);
  });
}

module.exports = { main };
