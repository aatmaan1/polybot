#!/usr/bin/env node
/**
 * MARKET DATA COLLECTOR
 * 
 * Collects comprehensive data from live BTC 15m markets every 5 seconds
 * for pattern analysis and strategy development.
 * 
 * Usage: node collect_market_data.js
 * 
 * Data is stored in: logs/market_data/{date}/ directory
 * - CSV files: One per market (market_slug.csv)
 * - JSON backup: Complete data in JSON format
 */

const fs = require('fs');
const path = require('path');
const { findMarketsByTimeframe, getMarketData } = require('./src/polymarket/market_monitor');
const { getLiveOddsFromTokenIds } = require('./src/polymarket/odds');
const { scrapePriceToBeat } = require('./src/polymarket/web_scraper');
const clob = require('./src/polymarket/clob');
const binanceREST = require('./src/data/binance_rest');
const { formatTime } = require('./src/utils/time');
const axios = require('axios');

// Configuration
const COLLECTION_INTERVAL_MS = 5000; // 5 seconds
const DATA_DIR = path.join(__dirname, 'logs', 'market_data');
const TIMESTAMP_FORMAT = 'YYYY-MM-DD_HH-mm-ss';
const PREVENT_SLEEP = process.env.PREVENT_SLEEP !== 'false'; // Default: true

// Colors for console
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  dim: '\x1b[2m'
};

// Global state
let isRunning = false;
let currentMarkets = new Map(); // marketSlug -> market data
let activeMarketSlugs = new Set(); // Currently active markets being tracked
let expiredMarkets = new Map(); // marketSlug -> { expiredAt, finalOutcome }
let collectionStats = {
  startTime: null,
  totalSnapshots: 0,
  marketsTracked: 0,
  marketsExpired: 0,
  marketsSwitched: 0,
  errors: 0
};

/**
 * Initialize data directory structure
 */
function initializeDataDirectory() {
  const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
  const dayDir = path.join(DATA_DIR, today);
  
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  
  if (!fs.existsSync(dayDir)) {
    fs.mkdirSync(dayDir, { recursive: true });
  }
  
  return dayDir;
}

/**
 * Get today's data directory
 */
function getDataDirectory() {
  const today = new Date().toISOString().split('T')[0];
  return path.join(DATA_DIR, today);
}

/**
 * Fetch full orderbook (ALL levels, not just top 5)
 * @param {string|number} tokenId - Token ID
 * @param {string} tokenType - 'UP' or 'DOWN'
 * @returns {Promise<object|null>} Full orderbook with all levels
 */
async function fetchFullOrderbook(tokenId, tokenType = 'UP') {
  try {
    if (!tokenId) {
      return null;
    }

    const CLOB_API = 'https://clob.polymarket.com/book';
    const response = await axios.get(CLOB_API, {
      params: { token_id: tokenId.toString() },
      timeout: 5000
    });

    if (!response.data || !response.data.bids || !response.data.asks) {
      return null;
    }

    // Parse ALL bids and asks (not just top 5)
    const bids = response.data.bids.map(b => ({
      price: parseFloat(b.price),
      size: parseFloat(b.size),
      value: parseFloat(b.price) * parseFloat(b.size) // Liquidity at this level
    })).sort((a, b) => b.price - a.price); // Sort descending (highest bid first)

    const asks = response.data.asks.map(a => ({
      price: parseFloat(a.price),
      size: parseFloat(a.size),
      value: parseFloat(a.price) * parseFloat(a.size) // Liquidity at this level
    })).sort((a, b) => a.price - b.price); // Sort ascending (lowest ask first)

    if (bids.length === 0 || asks.length === 0) {
      return null;
    }

    // Get best bid and ask
    const bestBid = bids[0];
    const bestAsk = asks[0];

    // Calculate mid price (odds)
    const midPrice = (bestBid.price + bestAsk.price) / 2;

    // Calculate spread
    const spread = bestAsk.price - bestBid.price;
    const spreadPercent = (spread / midPrice) * 100;

    // Calculate cumulative liquidity (running totals)
    let cumulativeBidLiquidity = 0;
    const bidsWithCumulative = bids.map(bid => {
      cumulativeBidLiquidity += bid.value;
      return {
        ...bid,
        cumulativeLiquidity: cumulativeBidLiquidity
      };
    });

    let cumulativeAskLiquidity = 0;
    const asksWithCumulative = asks.map(ask => {
      cumulativeAskLiquidity += ask.value;
      return {
        ...ask,
        cumulativeLiquidity: cumulativeAskLiquidity
      };
    });

    // Calculate total liquidity (all levels)
    const totalBidLiquidity = bids.reduce((sum, b) => sum + b.value, 0);
    const totalAskLiquidity = asks.reduce((sum, a) => sum + a.value, 0);
    const totalLiquidity = totalBidLiquidity + totalAskLiquidity;

    return {
      tokenType,
      bestBid: {
        price: bestBid.price,
        size: bestBid.size,
        value: bestBid.value
      },
      bestAsk: {
        price: bestAsk.price,
        size: bestAsk.size,
        value: bestAsk.value
      },
      midPrice,
      spread,
      spreadPercent,
      totalBids: bids.length,
      totalAsks: asks.length,
      totalBidLiquidity,
      totalAskLiquidity,
      totalLiquidity,
      timestamp: response.data.timestamp,
      // Store ALL levels (not just top 5)
      allBids: bidsWithCumulative,
      allAsks: asksWithCumulative,
      // Also keep top 5 for quick reference
      top5Bids: bidsWithCumulative.slice(0, 5),
      top5Asks: asksWithCumulative.slice(0, 5)
    };
  } catch (error) {
    if (error.response && error.response.status === 404) {
      // No orderbook exists yet
      return null;
    }
    return null; // Silently fail - we'll use fallback data
  }
}

/**
 * Collect snapshot for a single market
 */
async function collectMarketSnapshot(market) {
  try {
    const timestamp = Date.now();
    const marketSlug = market.slug;
    const conditionId = market.conditionId;
    
    // Get market metadata
    const marketData = await getMarketData(market);
    if (!marketData) {
      return null;
    }
    
    const upTokenId = marketData.upTokenId;
    const downTokenId = marketData.downTokenId;
    
    if (!upTokenId || !downTokenId) {
      console.warn(`[Collector] Missing token IDs for ${marketSlug}`);
      return null;
    }
    
    // Get live odds and orderbook
    const oddsData = await getLiveOddsFromTokenIds(upTokenId, downTokenId);
    if (!oddsData) {
      return null;
    }
    
    // Get BTC price with source tracking
    let btcPrice = null;
    let btcPriceSource = null;
    try {
      // Try Binance REST API
      const axios = require('axios');
      const tickerResponse = await axios.get('https://api.binance.com/api/v3/ticker/price', {
        params: { symbol: 'BTCUSDT' },
        timeout: 3000
      });
      btcPrice = parseFloat(tickerResponse.data.price);
      btcPriceSource = 'Binance';
    } catch (e) {
      // Fallback: try to get from state if available
      const state = require('./src/data/state');
      if (state.lastPrice) {
        btcPrice = state.lastPrice;
        btcPriceSource = 'State cache';
      } else {
        btcPriceSource = 'Not available';
      }
    }
    
    // Get strike price (opening price)
    let strikePrice = null;
    let openingPriceSource = null;
    try {
      strikePrice = await scrapePriceToBeat(marketSlug);
      openingPriceSource = 'Chainlink (scraped from Polymarket)';
    } catch (e) {
      // If scraping fails, try to parse from market data
      if (marketData.strikePrice) {
        strikePrice = marketData.strikePrice;
        openingPriceSource = 'Market data';
      }
    }
    
    // Calculate time remaining
    const endDate = new Date(market.endDate);
    const timeRemainingMs = Math.max(0, endDate - timestamp);
    const timeRemainingPercent = marketData.marketDurationMs 
      ? timeRemainingMs / marketData.marketDurationMs 
      : null;
    const timeRemainingMinutes = timeRemainingMs / (1000 * 60);
    
    // Extract odds
    const oddsUp = oddsData.odds?.up || null;
    const oddsDown = oddsData.odds?.down || null;
    
    // Extract best bid/ask from odds data (fallback)
    const bestBidAskUp = oddsData.bestBidAsk?.up || {};
    const bestBidAskDown = oddsData.bestBidAsk?.down || {};
    
    // Fetch FULL orderbooks (ALL levels, not just top 5)
    const orderbookSummaryUp = await fetchFullOrderbook(upTokenId, 'UP');
    const orderbookSummaryDown = await fetchFullOrderbook(downTokenId, 'DOWN');
    
    // Use orderbook summary if available, otherwise fallback to odds data
    const bestBidUp = orderbookSummaryUp?.bestBid?.price || bestBidAskUp.bid || null;
    const bestAskUp = orderbookSummaryUp?.bestAsk?.price || bestBidAskUp.ask || null;
    const bestBidUpSize = orderbookSummaryUp?.bestBid?.size || bestBidAskUp.bidSize || null;
    const bestAskUpSize = orderbookSummaryUp?.bestAsk?.size || bestBidAskUp.askSize || null;
    
    const bestBidDown = orderbookSummaryDown?.bestBid?.price || bestBidAskDown.bid || null;
    const bestAskDown = orderbookSummaryDown?.bestAsk?.price || bestBidAskDown.ask || null;
    const bestBidDownSize = orderbookSummaryDown?.bestBid?.size || bestBidAskDown.bidSize || null;
    const bestAskDownSize = orderbookSummaryDown?.bestAsk?.size || bestBidAskDown.askSize || null;
    
    // Calculate mid prices
    const midPriceUp = orderbookSummaryUp?.midPrice || oddsUp || null;
    const midPriceDown = orderbookSummaryDown?.midPrice || oddsDown || null;
    
    // Calculate spreads
    const spreadUp = orderbookSummaryUp?.spread || (bestBidUp !== null && bestAskUp !== null ? bestAskUp - bestBidUp : null);
    const spreadDown = orderbookSummaryDown?.spread || (bestBidDown !== null && bestAskDown !== null ? bestAskDown - bestBidDown : null);
    const spreadPercentUp = orderbookSummaryUp?.spreadPercent || (spreadUp && midPriceUp ? (spreadUp / midPriceUp) * 100 : null);
    const spreadPercentDown = orderbookSummaryDown?.spreadPercent || (spreadDown && midPriceDown ? (spreadDown / midPriceDown) * 100 : null);
    
    // Orderbook counts
    const totalBidsUp = orderbookSummaryUp?.totalBids || null;
    const totalAsksUp = orderbookSummaryUp?.totalAsks || null;
    const totalBidsDown = orderbookSummaryDown?.totalBids || null;
    const totalAsksDown = orderbookSummaryDown?.totalAsks || null;
    
    // Full orderbook liquidity (all levels)
    const totalBidLiquidityUp = orderbookSummaryUp?.totalBidLiquidity || null;
    const totalAskLiquidityUp = orderbookSummaryUp?.totalAskLiquidity || null;
    const totalLiquidityUp = orderbookSummaryUp?.totalLiquidity || null;
    const totalBidLiquidityDown = orderbookSummaryDown?.totalBidLiquidity || null;
    const totalAskLiquidityDown = orderbookSummaryDown?.totalAskLiquidity || null;
    const totalLiquidityDown = orderbookSummaryDown?.totalLiquidity || null;
    
    // Store full orderbook as JSON (for detailed analysis)
    const orderbookUpJSON = orderbookSummaryUp ? JSON.stringify({
      bids: orderbookSummaryUp.allBids,
      asks: orderbookSummaryUp.allAsks,
      timestamp: orderbookSummaryUp.timestamp
    }) : null;
    
    const orderbookDownJSON = orderbookSummaryDown ? JSON.stringify({
      bids: orderbookSummaryDown.allBids,
      asks: orderbookSummaryDown.allAsks,
      timestamp: orderbookSummaryDown.timestamp
    }) : null;
    
    // Calculate price vs strike
    let priceVsStrike = null;
    let priceVsStrikePercent = null;
    if (btcPrice && strikePrice) {
      priceVsStrike = btcPrice - strikePrice;
      priceVsStrikePercent = (priceVsStrike / strikePrice) * 100;
    }
    
    // Build snapshot object (matching LiveMarketMonitor structure)
    const snapshot = {
      timestamp,
      timestampISO: new Date(timestamp).toISOString(),
      marketSlug,
      conditionId,
      upTokenId,
      downTokenId,
      
      // Time data
      timeRemainingMs,
      timeRemainingPercent,
      timeRemainingMinutes: Math.round(timeRemainingMinutes * 100) / 100,
      marketDurationMs: marketData.marketDurationMs,
      
      // Odds data (mid prices) - KEY METRIC for pattern analysis
      oddsUp: midPriceUp,
      oddsDown: midPriceDown,
      midPriceUp,
      midPriceDown,
      
      // Best bid/ask with sizes
      bestBidUp,
      bestAskUp,
      bestBidUpSize,
      bestAskUpSize,
      bestBidDown,
      bestAskDown,
      bestBidDownSize,
      bestAskDownSize,
      
      // Spreads
      spreadUp,
      spreadDown,
      spreadPercentUp: spreadPercentUp ? Math.round(spreadPercentUp * 10000) / 10000 : null,
      spreadPercentDown: spreadPercentDown ? Math.round(spreadPercentDown * 10000) / 10000 : null,
      
      // Orderbook counts
      totalBidsUp,
      totalAsksUp,
      totalBidsDown,
      totalAsksDown,
      
      // Full orderbook liquidity (all levels)
      totalBidLiquidityUp,
      totalAskLiquidityUp,
      totalLiquidityUp,
      totalBidLiquidityDown,
      totalAskLiquidityDown,
      totalLiquidityDown,
      
      // Full orderbook data (JSON format for detailed analysis)
      orderbookUpJSON,
      orderbookDownJSON,
      
      // BTC price context
      btcPrice,
      btcPriceSource,
      strikePrice,
      openingPriceSource,
      priceVsStrike,
      priceVsStrikePercent: priceVsStrikePercent ? Math.round(priceVsStrikePercent * 10000) / 10000 : null,
      
      // Market metadata
      marketStartDate: market.startDate,
      marketEndDate: market.endDate,
      marketLiquidity: market.liquidity,
      marketVolume: market.volume,
      marketQuestion: market.question || marketData.question,
      
      // Key metrics for pattern analysis (prominently tracked)
      // These are the core metrics for deriving insights:
      // - timeRemainingMinutes: How much time left in market
      // - oddsUp: Current market probability for UP
      // - priceVsStrikePercent: How far BTC is from strike (direction and magnitude)
      // These three together determine consolidation patterns and entry opportunities
      
      // Orderbook timestamps
      orderbookTimestampUp: orderbookSummaryUp?.timestamp || null,
      orderbookTimestampDown: orderbookSummaryDown?.timestamp || null,
      
      // Final outcome (will be filled in later)
      finalResult: null,
      finalOddsUp: null,
      finalOddsDown: null
    };
    
    return snapshot;
    
  } catch (error) {
    console.error(`[Collector] Error collecting snapshot for ${market.slug}:`, error.message);
    collectionStats.errors++;
    return null;
  }
}

/**
 * Write snapshot to CSV file
 */
function writeSnapshotToCSV(marketSlug, snapshot) {
  const dataDir = getDataDirectory();
  const csvFile = path.join(dataDir, `${marketSlug}.csv`);
  
  // CSV headers - Key metrics first for easy analysis
  const headers = [
    // Core metrics for pattern analysis (most important)
    'timestamp', 'timestampISO', 'timeRemainingMinutes', 'oddsUp', 'priceVsStrikePercent',
    // Market identifiers
    'marketSlug', 'conditionId', 'upTokenId', 'downTokenId',
    // Time data
    'timeRemainingMs', 'timeRemainingPercent', 'marketDurationMs',
    // Odds and spreads
    'oddsDown', 'midPriceUp', 'midPriceDown',
    'bestBidUp', 'bestAskUp', 'bestBidUpSize', 'bestAskUpSize',
    'bestBidDown', 'bestAskDown', 'bestBidDownSize', 'bestAskDownSize',
    'spreadUp', 'spreadDown', 'spreadPercentUp', 'spreadPercentDown',
    // Orderbook counts
    'totalBidsUp', 'totalAsksUp', 'totalBidsDown', 'totalAsksDown',
    // Full orderbook liquidity (all levels)
    'totalBidLiquidityUp', 'totalAskLiquidityUp', 'totalLiquidityUp',
    'totalBidLiquidityDown', 'totalAskLiquidityDown', 'totalLiquidityDown',
    // Price context
    'btcPrice', 'btcPriceSource', 'strikePrice', 'openingPriceSource', 'priceVsStrike',
    // Market metadata
    'marketStartDate', 'marketEndDate', 'marketLiquidity', 'marketVolume', 'marketQuestion',
    'orderbookTimestampUp', 'orderbookTimestampDown',
    // Full orderbook JSON (stored as escaped JSON string)
    'orderbookUpJSON', 'orderbookDownJSON',
    // Final outcome
    'finalResult', 'finalOddsUp', 'finalOddsDown'
  ];
  
  // Check if file exists (to write headers)
  const fileExists = fs.existsSync(csvFile);
  
  // Convert snapshot to CSV row
  const row = headers.map(header => {
    const value = snapshot[header];
    if (value === null || value === undefined) return '';
    
    // Special handling for JSON fields
    if (header === 'orderbookUpJSON' || header === 'orderbookDownJSON') {
      if (value) {
        // Escape JSON for CSV (double quotes)
        return `"${String(value).replace(/"/g, '""')}"`;
      }
      return '';
    }
    
    // Escape commas and quotes in CSV
    const str = String(value);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }).join(',');
  
  // Write to file
  const line = fileExists ? `\n${row}` : `${headers.join(',')}\n${row}`;
  fs.appendFileSync(csvFile, line);
}

/**
 * Write full orderbook to separate JSON file (for detailed analysis)
 */
function writeOrderbookToJSON(marketSlug, snapshot) {
  if (!snapshot.orderbookUpJSON && !snapshot.orderbookDownJSON) {
    return; // No orderbook data
  }
  
  const dataDir = getDataDirectory();
  const orderbookDir = path.join(dataDir, 'orderbooks');
  
  if (!fs.existsSync(orderbookDir)) {
    fs.mkdirSync(orderbookDir, { recursive: true });
  }
  
  const orderbookFile = path.join(orderbookDir, `${marketSlug}_${snapshot.timestamp}.json`);
  
  const orderbookData = {
    timestamp: snapshot.timestamp,
    timestampISO: snapshot.timestampISO,
    marketSlug,
    timeRemainingMinutes: snapshot.timeRemainingMinutes,
    oddsUp: snapshot.oddsUp,
    priceVsStrikePercent: snapshot.priceVsStrikePercent,
    up: snapshot.orderbookUpJSON ? JSON.parse(snapshot.orderbookUpJSON) : null,
    down: snapshot.orderbookDownJSON ? JSON.parse(snapshot.orderbookDownJSON) : null
  };
  
  fs.writeFileSync(orderbookFile, JSON.stringify(orderbookData, null, 2));
}

/**
 * Write snapshot to JSON backup
 */
function writeSnapshotToJSON(marketSlug, snapshot) {
  const dataDir = getDataDirectory();
  const jsonFile = path.join(dataDir, `${marketSlug}.jsonl`);
  
  // Append as JSONL (one JSON object per line)
  fs.appendFileSync(jsonFile, JSON.stringify(snapshot) + '\n');
}

/**
 * Update final outcomes for expired markets
 */
async function updateFinalOutcomes() {
  for (const [marketSlug, market] of currentMarkets.entries()) {
    const endDate = new Date(market.endDate);
    const now = Date.now();
    
    // If market expired more than 1 minute ago, try to get final outcome
    if (now > endDate.getTime() + 60000) {
      try {
        const marketData = await getMarketData(market);
        if (marketData && marketData.finalOutcome) {
          // Update all snapshots for this market
          const dataDir = getDataDirectory();
          const csvFile = path.join(dataDir, `${marketSlug}.csv`);
          
          if (fs.existsSync(csvFile)) {
            // Read CSV, update finalResult column, write back
            const csvContent = fs.readFileSync(csvFile, 'utf8');
            const lines = csvContent.split('\n');
            
            // Update header if needed
            if (!lines[0].includes('finalResult')) {
              lines[0] += ',finalResult,finalOddsUp,finalOddsDown';
            }
            
            // Update all data rows
            for (let i = 1; i < lines.length; i++) {
              if (lines[i].trim()) {
                const cols = lines[i].split(',');
                // Remove old finalResult columns if they exist
                while (cols.length > lines[0].split(',').length - 3) {
                  cols.pop();
                }
                // Add final outcome
                cols.push(marketData.finalOutcome);
                cols.push(marketData.finalOddsUp || '');
                cols.push(marketData.finalOddsDown || '');
                lines[i] = cols.join(',');
              }
            }
            
            fs.writeFileSync(csvFile, lines.join('\n'));
          }
          
          // Remove from active tracking
          currentMarkets.delete(marketSlug);
        }
      } catch (e) {
        // Market might not be settled yet, continue
      }
    }
  }
}

/**
 * Check if market has expired
 */
function isMarketExpired(market) {
  const endDate = new Date(market.endDate);
  return Date.now() > endDate.getTime();
}

/**
 * Find next live market to track
 */
async function findNextLiveMarket(excludeSlugs = new Set()) {
  try {
    const markets = await findMarketsByTimeframe('15m');
    
    // Filter out excluded markets and expired ones
    const liveMarkets = markets.filter(m => {
      if (excludeSlugs.has(m.slug)) return false;
      if (isMarketExpired(m)) return false;
      return true;
    });
    
    // Return the earliest closing market (most urgent)
    if (liveMarkets.length > 0) {
      return liveMarkets[0]; // Markets are already sorted by end date
    }
    
    return null;
  } catch (error) {
    console.error(`[Collector] Error finding next market:`, error.message);
    return null;
  }
}

/**
 * Main collection loop
 */
async function collectData() {
  if (!isRunning) return;
  
  try {
    // Discover live markets
    const markets = await findMarketsByTimeframe('15m');
    
    // Update current markets map
    const discoveredMarketSlugs = new Set();
    for (const market of markets) {
      discoveredMarketSlugs.add(market.slug);
      
      // Add new markets
      if (!currentMarkets.has(market.slug) && !isMarketExpired(market)) {
        currentMarkets.set(market.slug, market);
        activeMarketSlugs.add(market.slug);
        collectionStats.marketsTracked++;
        console.log(`${colors.cyan}[Collector]${colors.reset} Started tracking: ${market.slug}`);
      }
    }
    
    // Check for expired markets and switch to new ones
    const now = Date.now();
    for (const [slug, market] of currentMarkets.entries()) {
      const endDate = new Date(market.endDate);
      const expired = now > endDate.getTime();
      
      if (expired && activeMarketSlugs.has(slug)) {
        // Market just expired - mark it
        activeMarketSlugs.delete(slug);
        expiredMarkets.set(slug, {
          expiredAt: now,
          market: market
        });
        collectionStats.marketsExpired++;
        console.log(`${colors.yellow}[Collector]${colors.reset} Market expired: ${slug}`);
        
        // Try to find a new market to track
        const nextMarket = await findNextLiveMarket(new Set(Array.from(currentMarkets.keys())));
        if (nextMarket && !currentMarkets.has(nextMarket.slug)) {
          currentMarkets.set(nextMarket.slug, nextMarket);
          activeMarketSlugs.add(nextMarket.slug);
          collectionStats.marketsSwitched++;
          console.log(`${colors.green}[Collector]${colors.reset} Auto-switched to new market: ${nextMarket.slug}`);
        }
      }
    }
    
    // Also check if we need to add more markets (if we have capacity)
    // Track up to 3 markets simultaneously
    if (activeMarketSlugs.size < 3) {
      const nextMarket = await findNextLiveMarket(activeMarketSlugs);
      if (nextMarket) {
        currentMarkets.set(nextMarket.slug, nextMarket);
        activeMarketSlugs.add(nextMarket.slug);
        collectionStats.marketsTracked++;
        console.log(`${colors.cyan}[Collector]${colors.reset} Added additional market: ${nextMarket.slug}`);
      }
    }
    
    // Collect snapshots for all active markets (and recently expired ones for final outcome)
    const snapshotPromises = Array.from(currentMarkets.values())
      .filter(m => {
        const endDate = new Date(m.endDate);
        // Include active markets OR markets that expired < 2 minutes ago (for final outcome capture)
        return Date.now() < endDate.getTime() + 120000;
      })
      .map(market => collectMarketSnapshot(market));
    
    const snapshots = await Promise.all(snapshotPromises);
    
    // Write snapshots to files
    let validSnapshots = 0;
    for (let i = 0; i < snapshots.length; i++) {
      const snapshot = snapshots[i];
      if (snapshot) {
        const market = Array.from(currentMarkets.values())[i];
        writeSnapshotToCSV(market.slug, snapshot);
        writeSnapshotToJSON(market.slug, snapshot);
        writeOrderbookToJSON(market.slug, snapshot); // Write full orderbook to separate JSON
        validSnapshots++;
        collectionStats.totalSnapshots++;
      }
    }
    
    // Update final outcomes for expired markets
    await updateFinalOutcomes();
    
    // Print status
    const runtime = Math.floor((Date.now() - collectionStats.startTime) / 1000);
    const runtimeStr = `${Math.floor(runtime / 60)}m ${runtime % 60}s`;
    
    process.stdout.write(`\r${colors.dim}[Collector]${colors.reset} ` +
      `Active: ${activeMarketSlugs.size} | ` +
      `Total: ${currentMarkets.size} | ` +
      `Snapshots: ${collectionStats.totalSnapshots} | ` +
      `Valid: ${validSnapshots} | ` +
      `Expired: ${collectionStats.marketsExpired} | ` +
      `Switched: ${collectionStats.marketsSwitched} | ` +
      `Runtime: ${runtimeStr}     `);
    
  } catch (error) {
    console.error(`\n[Collector] Error in collection loop:`, error.message);
    collectionStats.errors++;
  }
  
  // Schedule next collection
  if (isRunning) {
    setTimeout(collectData, COLLECTION_INTERVAL_MS);
  }
}

/**
 * Prevent system sleep (macOS)
 */
function preventSleep() {
  if (process.platform === 'darwin' && PREVENT_SLEEP) {
    const { spawn } = require('child_process');
    // Use caffeinate to prevent sleep
    const caffeinate = spawn('caffeinate', ['-d', '-i', '-m', '-s', '-u']);
    
    caffeinate.on('error', (err) => {
      console.warn(`${colors.yellow}[Collector]${colors.reset} Could not prevent sleep: ${err.message}`);
      console.warn(`${colors.yellow}[Collector]${colors.reset} Data collection will pause if laptop sleeps`);
    });
    
    console.log(`${colors.green}✓${colors.reset} Sleep prevention enabled (caffeinate)`);
    
    // Cleanup on exit
    process.on('SIGINT', () => {
      caffeinate.kill();
    });
    process.on('SIGTERM', () => {
      caffeinate.kill();
    });
    
    return caffeinate;
  } else if (PREVENT_SLEEP) {
    console.log(`${colors.yellow}[Collector]${colors.reset} Sleep prevention not available on ${process.platform}`);
    console.log(`${colors.yellow}[Collector]${colors.reset} Data collection will pause if system sleeps`);
  }
  
  return null;
}

/**
 * Initialize and start collection
 */
async function start() {
  console.log(`${colors.blue}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.blue}                    MARKET DATA COLLECTOR${colors.reset}`);
  console.log(`${colors.blue}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
  console.log('');
  
  // Prevent sleep (macOS)
  const caffeinateProcess = preventSleep();
  if (!caffeinateProcess && PREVENT_SLEEP) {
    console.log(`${colors.yellow}⚠️${colors.reset} To prevent sleep on macOS, run: caffeinate -d -i -m -s -u`);
    console.log(`${colors.yellow}⚠️${colors.reset} Or set PREVENT_SLEEP=false to disable this warning`);
    console.log('');
  }
  
  // Initialize CLOB
  try {
    await clob.initialize();
    console.log(`${colors.green}✓${colors.reset} CLOB client initialized`);
  } catch (error) {
    console.error(`${colors.red}✗${colors.reset} Failed to initialize CLOB:`, error.message);
    console.error('  Note: CLOB initialization requires PRIVATE_KEY. Some features may be limited.');
  }
  
  // Initialize Binance REST (if method exists)
  try {
    if (typeof binanceREST.initialize === 'function') {
      await binanceREST.initialize();
      console.log(`${colors.green}✓${colors.reset} Binance REST client initialized`);
    } else {
      // Binance REST doesn't need explicit initialization
      console.log(`${colors.green}✓${colors.reset} Binance REST ready`);
    }
  } catch (error) {
    console.error(`${colors.red}✗${colors.reset} Failed to initialize Binance:`, error.message);
  }
  
  // Initialize data directory
  const dataDir = initializeDataDirectory();
  console.log(`${colors.green}✓${colors.reset} Data directory: ${dataDir}`);
  console.log('');
  
  // Start collection
  isRunning = true;
  collectionStats.startTime = Date.now();
  
  console.log(`${colors.cyan}[Collector]${colors.reset} Starting data collection...`);
  console.log(`${colors.cyan}[Collector]${colors.reset} Collection interval: ${COLLECTION_INTERVAL_MS / 1000}s`);
  console.log(`${colors.cyan}[Collector]${colors.reset} Press Ctrl+C to stop`);
  console.log('');
  
  // Start collection loop
  await collectData();
}

/**
 * Graceful shutdown
 */
function shutdown() {
  console.log(`\n\n${colors.yellow}[Collector]${colors.reset} Shutting down...`);
  isRunning = false;
  
  const runtime = Math.floor((Date.now() - collectionStats.startTime) / 1000);
  const runtimeStr = `${Math.floor(runtime / 60)}m ${runtime % 60}s`;
  
  console.log(`${colors.cyan}[Collector]${colors.reset} Collection Summary:`);
  console.log(`  Runtime: ${runtimeStr}`);
  console.log(`  Markets tracked: ${collectionStats.marketsTracked}`);
  console.log(`  Total snapshots: ${collectionStats.totalSnapshots}`);
  console.log(`  Errors: ${collectionStats.errors}`);
  console.log(`  Data location: ${getDataDirectory()}`);
  console.log('');
  console.log(`${colors.green}✓${colors.reset} Data collection stopped`);
  
  process.exit(0);
}

// Handle Ctrl+C
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Start the collector
start().catch(error => {
  console.error(`${colors.red}[Collector]${colors.reset} Fatal error:`, error);
  process.exit(1);
});

