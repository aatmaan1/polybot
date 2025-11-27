/**
 * MODULE 3: Comprehensive BTC Market Monitor
 * Continuously discovers and tracks ALL live BTC markets with full metadata
 */

const axios = require('axios');
const clob = require('./clob');
const { mapOrderbook } = require('./mapper');
const { extractUpProbability, getBestBidAsk } = require('./odds');
const { get15mIntervalStart } = require('../utils/time');
const { findLiveBTC15mMarketsFromWeb, scrapeMarketPage } = require('./web_scraper');

const POLYMARKET_API = 'https://gamma-api.polymarket.com';

/**
 * Parse strike price from market question
 * Looks for patterns like "$50,000", "$50000", "above $X", etc.
 */
function parseStrikePrice(question) {
  if (!question) return null;
  
  // Common patterns: "$50,000", "$50000", "above $X", "below $X"
  const patterns = [
    /\$([\d,]+(?:\.\d+)?)/g,  // $50,000 or $50000.50
    /above\s+\$?([\d,]+(?:\.\d+)?)/i,
    /below\s+\$?([\d,]+(?:\.\d+)?)/i,
    /at\s+\$?([\d,]+(?:\.\d+)?)/i,
    /(\d{4,}(?:\.\d+)?)/g  // 4+ digit numbers (likely prices)
  ];
  
  for (const pattern of patterns) {
    const matches = question.match(pattern);
    if (matches && matches.length > 0) {
      // Extract number from match
      const priceStr = matches[0].replace(/[$,]/g, '');
      const price = parseFloat(priceStr);
      if (price > 1000 && price < 1000000) { // Reasonable BTC price range
        return price;
      }
    }
  }
  
  return null;
}

/**
 * Parse market period/duration from question or end date
 */
function parseMarketPeriod(question, startDate, endDate) {
  if (!startDate || !endDate) return null;
  
  const start = new Date(startDate);
  const end = new Date(endDate);
  const durationMs = end - start;
  const durationMinutes = durationMs / (1000 * 60);
  
  // Common periods: 1m, 5m, 15m, 1h, 4h, 1d
  if (durationMinutes <= 2) return '1m';
  if (durationMinutes <= 7) return '5m';
  if (durationMinutes <= 20) return '15m';
  if (durationMinutes <= 90) return '1h';
  if (durationMinutes <= 300) return '4h';
  if (durationMinutes <= 1500) return '1d';
  
  return `${Math.round(durationMinutes)}m`;
}

/**
 * Calculate time remaining until market end
 */
function calculateTimeRemaining(endDate) {
  if (!endDate) return null;
  
  const end = new Date(endDate);
  const now = Date.now();
  const remainingMs = end - now;
  
  if (remainingMs < 0) return { expired: true, ms: 0, seconds: 0, minutes: 0, hours: 0 };
  
  const seconds = Math.floor(remainingMs / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  
  return {
    expired: false,
    ms: remainingMs,
    seconds,
    minutes,
    hours,
    formatted: `${hours}h ${minutes % 60}m ${seconds % 60}s`
  };
}

/**
 * Extract token IDs from market outcomes
 * Returns { upTokenId: 0 or 1, downTokenId: 0 or 1 }
 * Also handles clobTokenIds array from API response
 */
function extractTokenIds(market) {
  // Check if market has clobTokenIds (from Gamma API)
  if (market.clobTokenIds) {
    try {
      const tokenIds = typeof market.clobTokenIds === 'string' 
        ? JSON.parse(market.clobTokenIds) 
        : market.clobTokenIds;
      
      if (Array.isArray(tokenIds) && tokenIds.length >= 2) {
        // First token is usually UP, second is DOWN
        // But we need to verify from outcomes
        const outcomes = market.outcomes || [];
        if (typeof outcomes === 'string') {
          try {
            const parsedOutcomes = JSON.parse(outcomes);
            if (Array.isArray(parsedOutcomes)) {
              // Check outcome order
              const firstOutcome = parsedOutcomes[0]?.toLowerCase() || '';
              if (firstOutcome.includes('up') || firstOutcome.includes('yes')) {
                return { upTokenId: 0, downTokenId: 1, clobTokenIds: tokenIds };
              } else {
                return { upTokenId: 1, downTokenId: 0, clobTokenIds: tokenIds };
              }
            }
          } catch (e) {
            // Not JSON, continue
          }
        }
        
        // Default: assume first is UP, second is DOWN
        return { upTokenId: 0, downTokenId: 1, clobTokenIds: tokenIds };
      }
    } catch (e) {
      // Failed to parse, continue with fallback
    }
  }
  
  // Fallback: Try to identify from outcomes array
  const outcomes = market.outcomes || [];
  let upTokenId = null;
  let downTokenId = null;
  
  // Try to identify UP/DOWN from outcome titles
  for (let i = 0; i < outcomes.length; i++) {
    const outcome = typeof outcomes[i] === 'string' ? outcomes[i] : (outcomes[i]?.title || outcomes[i]?.name || '');
    const title = outcome.toLowerCase();
    
    if (title.includes('yes') || title.includes('up') || title.includes('above') || title.includes('higher')) {
      upTokenId = i;
    } else if (title.includes('no') || title.includes('down') || title.includes('below') || title.includes('lower')) {
      downTokenId = i;
    }
  }
  
  // Default fallback: assume 0=UP, 1=DOWN
  if (upTokenId === null) upTokenId = 0;
  if (downTokenId === null) downTokenId = 1;
  
  return { upTokenId, downTokenId };
}

/**
 * Parse start and end times from BTC 15m market slug
 * Slug format: btc-updown-15m-{timestamp}
 * Returns { startDate, endDate } in ISO format
 */
function parse15mMarketTimes(slug) {
  if (!slug || !slug.includes('btc-updown-15m-')) {
    return null;
  }
  
  try {
    // Extract timestamp from slug
    const timestampStr = slug.split('btc-updown-15m-')[1];
    if (!timestampStr) return null;
    
    const timestamp = parseInt(timestampStr);
    if (isNaN(timestamp)) return null;
    
    // Convert timestamp to Date (timestamp is in seconds)
    const startDate = new Date(timestamp * 1000);
    const endDate = new Date(startDate.getTime() + 15 * 60 * 1000); // Add 15 minutes
    
    return {
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      startTimestamp: timestamp,
      endTimestamp: Math.floor(endDate.getTime() / 1000)
    };
  } catch (error) {
    return null;
  }
}

/**
 * Get comprehensive market data including live odds and orderbook
 */
async function getMarketData(market) {
  const conditionId = market.conditionId || market.condition_id || market.id;
  if (!conditionId) return null;
  
  const tokenIds = extractTokenIds(market);
  
  // Extract actual token IDs from clobTokenIds array
  let actualUpTokenId = null;
  let actualDownTokenId = null;
  
  if (tokenIds.clobTokenIds && Array.isArray(tokenIds.clobTokenIds) && tokenIds.clobTokenIds.length >= 2) {
    // tokenIds.upTokenId and tokenIds.downTokenId are indices (0 or 1)
    // Use them to get the actual token IDs from clobTokenIds array
    actualUpTokenId = tokenIds.clobTokenIds[tokenIds.upTokenId];
    actualDownTokenId = tokenIds.clobTokenIds[tokenIds.downTokenId];
  }
  
  // CLOB API uses format: conditionId-tokenIndex
  // tokenIndex is 0 or 1 (not the ERC1155 token ID)
  // So we use the indices directly: upTokenId (0 or 1) and downTokenId (0 or 1)
  const upTokenIdForCLOB = tokenIds.upTokenId; // Index: 0 or 1
  const downTokenIdForCLOB = tokenIds.downTokenId; // Index: 0 or 1
  
  // Parse start/end times from slug for 15m markets (more accurate than API dates)
  let startDate = market.start_date_iso || market.startDate;
  let endDate = market.end_date_iso || market.endDate;
  
  if (market.slug && market.slug.includes('btc-updown-15m-')) {
    const parsedTimes = parse15mMarketTimes(market.slug);
    if (parsedTimes) {
      startDate = parsedTimes.startDate;
      endDate = parsedTimes.endDate;
    }
  }
  
  // Get live odds from Gamma API market endpoint (PRIMARY SOURCE)
  // The Gamma API returns bestBid and bestAsk directly in the market object
  // This is what the frontend uses and is the most reliable source
  let oddsUp = null;
  let oddsDown = null;
  let bestBidAskUp = null;
  let bestBidAskDown = null;
  let orderbookUp = null;
  let orderbookDown = null;
  
  // Fetch fresh market data from Gamma API to get latest bestBid/bestAsk
  // IMPORTANT: Always fetch fresh data - don't use cached market object
  try {
    const marketSlug = market.slug;
    if (marketSlug) {
      // Add timestamp to prevent caching (though API might still cache)
      const gammaResponse = await axios.get(`${POLYMARKET_API}/markets`, {
        params: { 
          slug: marketSlug,
          _t: Date.now() // Prevent browser/CDN caching
        },
        timeout: 5000,
        headers: {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache'
        }
      });
      
      if (gammaResponse.data && Array.isArray(gammaResponse.data) && gammaResponse.data.length > 0) {
        const freshMarket = gammaResponse.data[0];
        
        // Gamma API returns bestBid and bestAsk directly
        if (freshMarket.bestBid !== undefined && freshMarket.bestAsk !== undefined && 
            freshMarket.bestBid !== null && freshMarket.bestAsk !== null) {
          // Calculate mid price from best bid/ask
          const bestBid = parseFloat(freshMarket.bestBid);
          const bestAsk = parseFloat(freshMarket.bestAsk);
          const midPrice = (bestBid + bestAsk) / 2;
          
          // For UP/DOWN markets, mid price represents UP probability
          oddsUp = midPrice;
          oddsDown = 1 - midPrice;
          
          // Set best bid/ask for UP (first outcome)
          bestBidAskUp = {
            bid: bestBid,
            ask: bestAsk,
            bidSize: null, // Not available from Gamma API
            askSize: null  // Not available from Gamma API
          };
          
          // For DOWN, best bid/ask would be inverted (1 - bestAsk, 1 - bestBid)
          // Since UP + DOWN = 1, DOWN bid = 1 - UP ask, DOWN ask = 1 - UP bid
          bestBidAskDown = {
            bid: 1 - bestAsk, // Inverse of UP ask
            ask: 1 - bestBid, // Inverse of UP bid
            bidSize: null,
            askSize: null
          };
        } else {
          console.warn(`[MarketMonitor] Gamma API market missing bestBid/bestAsk for ${marketSlug}`);
        }
      }
    }
  } catch (error) {
    console.warn(`[MarketMonitor] Error fetching live odds from Gamma API:`, error.message);
  }
  
  // Fallback to outcomePrices if Gamma API didn't return bestBid/bestAsk
  if (oddsUp === null || oddsDown === null) {
    if (market.outcomePrices) {
      try {
        const outcomePrices = typeof market.outcomePrices === 'string' 
          ? JSON.parse(market.outcomePrices) 
          : market.outcomePrices;
        if (Array.isArray(outcomePrices) && outcomePrices.length >= 2) {
          oddsUp = parseFloat(outcomePrices[0]);
          oddsDown = parseFloat(outcomePrices[1]);
        }
      } catch (e) {
        // Ignore parsing errors
      }
    }
  }
  
  // Parse strike price
  const strikePrice = parseStrikePrice(market.question || market.title);
  
  // Calculate time remaining
  const timeRemaining = calculateTimeRemaining(endDate);
  
  // Parse market period
  const period = parseMarketPeriod(
    market.question || market.title,
    startDate,
    endDate
  );
  
  return {
    // Basic market info
    marketId: conditionId,
    question: market.question || market.title,
    slug: market.slug,
    active: market.active !== false,
    
    // Timing (parsed from slug for 15m markets)
    startDate: startDate,
    endDate: endDate,
    period: period,
    timeRemaining: timeRemaining,
    
    // Resolution source (for determining price source)
    resolutionSource: market.resolutionSource || market.resolution_source,
    
    // Price to beat
    strikePrice: strikePrice,
    
    // Token IDs
    tokenIds: tokenIds,
    upTokenId: actualUpTokenId || tokenIds.upTokenId, // Actual token ID if available, otherwise index
    downTokenId: actualDownTokenId || tokenIds.downTokenId, // Actual token ID if available, otherwise index
    upTokenIndex: tokenIds.upTokenId, // Index (0 or 1)
    downTokenIndex: tokenIds.downTokenId, // Index (0 or 1)
    clobTokenIds: tokenIds.clobTokenIds || [], // Full array of token IDs
    
    // Live odds
    odds: {
      up: oddsUp,
      down: oddsDown
    },
    
    // Best bid/ask
    bestBidAsk: {
      up: bestBidAskUp,
      down: bestBidAskDown
    },
    
    // Orderbooks
    orderbooks: {
      up: orderbookUp,
      down: orderbookDown
    },
    
    // Market stats
    liquidity: market.liquidity || 0,
    volume: market.volume || 0,
    
    // Timestamp
    lastUpdated: Date.now()
  };
}

/**
 * Generate hourly market slug
 * Format: bitcoin-up-or-down-{month}-{day}-{hour}{am/pm}-et
 */
function generateHourlySlug(date, hour) {
  const month = date.toLocaleString('en-US', { month: 'long' }).toLowerCase();
  const day = date.getDate();
  const hour12 = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
  const ampm = hour < 12 ? 'am' : 'pm';
  return `bitcoin-up-or-down-${month}-${day}-${hour12}${ampm}-et`;
}

/**
 * Generate 4h market slug
 * Format: btc-updown-4h-{timestamp}
 */
function generate4hSlug(timestamp) {
  return `btc-updown-4h-${timestamp}`;
}

/**
 * Generate daily market slug
 * Format: bitcoin-up-or-down-on-{month}-{day}
 */
function generateDailySlug(date) {
  const month = date.toLocaleString('en-US', { month: 'long' }).toLowerCase();
  const day = date.getDate();
  return `bitcoin-up-or-down-on-${month}-${day}`;
}

/**
 * Generate weekly market slug (if pattern exists)
 * Format: bitcoin-above-on-{month}-{day}
 */
function generateWeeklySlug(date) {
  const month = date.toLocaleString('en-US', { month: 'long' }).toLowerCase();
  const day = date.getDate();
  return `bitcoin-above-on-${month}-${day}`;
}

/**
 * Generate monthly market slug
 * Format: what-price-will-bitcoin-hit-in-{month}-{year}
 */
function generateMonthlySlug(date) {
  const month = date.toLocaleString('en-US', { month: 'long' }).toLowerCase();
  const year = date.getFullYear();
  return `what-price-will-bitcoin-hit-in-${month}-${year}`;
}

/**
 * Find ALL BTC-related markets from Polymarket
 * Combines API and web scraping for comprehensive discovery
 */
async function findAllBTCMarkets() {
  const allMarkets = [];
  const seenIds = new Set();
  
  try {
    // Strategy 1: Find BTC-15m markets by slug pattern (most reliable method)
    // BTC-15m markets use format: btc-updown-15m-{timestamp}
    const nowUnix = Math.floor(Date.now() / 1000);
    const fifteenMinutes = 15 * 60;
    const btc15mMarkets = [];
    
    console.log('[MarketMonitor] Finding BTC-15m markets via slug pattern...');
    
    // Check current and next 24 intervals (6 hours of markets - covers past and future)
    // Check future markets (negative i) and past markets (positive i)
    // i = -8 means 2 hours in the future, i = 24 means 6 hours in the past
    for (let i = -8; i < 24; i++) {
      const intervalTimestamp = Math.floor(nowUnix / fifteenMinutes) * fifteenMinutes - (i * fifteenMinutes);
      const slug = `btc-updown-15m-${intervalTimestamp}`;
      
      try {
        const response = await axios.get(`${POLYMARKET_API}/markets`, {
          params: { slug: slug },
          timeout: 5000
        });
        
        if (response.data && Array.isArray(response.data) && response.data.length > 0) {
          const market = response.data[0];
          const id = market.conditionId || market.condition_id || market.id;
          if (id && !seenIds.has(id)) {
            seenIds.add(id);
            allMarkets.push(market);
            btc15mMarkets.push(market);
          }
        }
        
        // Small delay to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 100));
      } catch (error) {
        // Market doesn't exist for this timestamp, continue
      }
    }
    
    console.log(`[MarketMonitor] Found ${btc15mMarkets.length} BTC-15m markets via slug pattern`);
    
    // Strategy 1.5: Find BTC hourly markets by slug pattern
    // Hourly markets use format: bitcoin-up-or-down-{month}-{day}-{hour}{am/pm}-et
    const nowDate = new Date();
    const hourlyMarkets = [];
    
    console.log('[MarketMonitor] Finding BTC hourly markets via slug pattern...');
    
    // Check today and tomorrow (48 hours of markets)
    for (let dayOffset = 0; dayOffset <= 1; dayOffset++) {
      const date = new Date(nowDate);
      date.setDate(date.getDate() + dayOffset);
      date.setHours(0, 0, 0, 0);
      
      // Check all 24 hours
      for (let h = 0; h < 24; h++) {
        const testDate = new Date(date);
        testDate.setHours(h, 0, 0, 0);
        
        const slug = generateHourlySlug(testDate, h);
        
        try {
          const response = await axios.get(`${POLYMARKET_API}/markets`, {
            params: { slug },
            timeout: 5000
          });
          
          if (response.data && Array.isArray(response.data) && response.data.length > 0) {
            const market = response.data[0];
            const id = market.conditionId || market.condition_id || market.id;
            if (id && !seenIds.has(id)) {
              seenIds.add(id);
              allMarkets.push(market);
              hourlyMarkets.push(market);
            }
          }
          
          await new Promise(resolve => setTimeout(resolve, 50));
        } catch (error) {
          // Market doesn't exist for this hour, continue
        }
      }
    }
    
    console.log(`[MarketMonitor] Found ${hourlyMarkets.length} BTC hourly markets via slug pattern`);
    
    // Strategy 1.6: Find BTC 4h markets by slug pattern
    // 4h markets use format: btc-updown-4h-{timestamp}
    // Timestamps align to 4-hour intervals in ET: 12:00AM, 4:00AM, 8:00AM, 12:00PM, 4:00PM, 8:00PM ET
    // ET is UTC-5, so ET times map to: 5AM, 9AM, 1PM, 5PM, 9PM, 1AM UTC
    const fourHourMarkets = [];
    const fourHours = 4 * 60 * 60; // 4 hours in seconds
    const etOffset = 5 * 60 * 60; // ET is UTC-5
    
    console.log('[MarketMonitor] Finding BTC-4h markets via slug pattern...');
    
    // Convert current time to ET, then round to nearest 4h interval
    const nowET = nowUnix - etOffset;
    const current4hIntervalET = Math.floor(nowET / fourHours) * fourHours;
    const current4hIntervalUTC = current4hIntervalET + etOffset;
    
    // Check a wider range: past 2 intervals and future 8 intervals (40 hours total)
    for (let i = -2; i < 10; i++) {
      const intervalTimestampET = current4hIntervalET - (i * fourHours);
      const intervalTimestampUTC = intervalTimestampET + etOffset;
      const slug = generate4hSlug(intervalTimestampUTC);
      
      try {
        const response = await axios.get(`${POLYMARKET_API}/markets`, {
          params: { slug },
          timeout: 5000
        });
        
        if (response.data && Array.isArray(response.data) && response.data.length > 0) {
          const market = response.data[0];
          const id = market.conditionId || market.condition_id || market.id;
          if (id && !seenIds.has(id)) {
            seenIds.add(id);
            allMarkets.push(market);
            fourHourMarkets.push(market);
          }
        }
        
        await new Promise(resolve => setTimeout(resolve, 50));
      } catch (error) {
        // Market doesn't exist for this timestamp, continue
      }
    }
    
    console.log(`[MarketMonitor] Found ${fourHourMarkets.length} BTC-4h markets via slug pattern`);
    
    // Strategy 1.7: Find BTC daily markets by slug pattern
    // Daily markets use format: bitcoin-up-or-down-on-{month}-{day}
    const dailyMarkets = [];
    
    console.log('[MarketMonitor] Finding BTC daily markets via slug pattern...');
    
    // Check today and next 7 days
    for (let dayOffset = 0; dayOffset <= 7; dayOffset++) {
      const date = new Date(nowDate);
      date.setDate(date.getDate() + dayOffset);
      date.setHours(0, 0, 0, 0);
      
      const slug = generateDailySlug(date);
      
      try {
        const response = await axios.get(`${POLYMARKET_API}/markets`, {
          params: { slug },
          timeout: 5000
        });
        
        if (response.data && Array.isArray(response.data) && response.data.length > 0) {
          const market = response.data[0];
          const id = market.conditionId || market.condition_id || market.id;
          if (id && !seenIds.has(id)) {
            seenIds.add(id);
            allMarkets.push(market);
            dailyMarkets.push(market);
          }
        }
        
        await new Promise(resolve => setTimeout(resolve, 50));
      } catch (error) {
        // Market doesn't exist for this day, continue
      }
    }
    
    console.log(`[MarketMonitor] Found ${dailyMarkets.length} BTC daily markets via slug pattern`);
    
    // Strategy 1.8: Find BTC weekly markets
    // Weekly markets can have various formats:
    // - bitcoin-above-on-{month}-{day}
    // - "What price will Bitcoin hit November 24-30?"
    // - Date ranges in questions
    const weeklyMarkets = [];
    
    console.log('[MarketMonitor] Finding BTC weekly markets...');
    
    // Strategy 1.8a: Try slug pattern
    for (let weekOffset = 0; weekOffset <= 8; weekOffset++) {
      const date = new Date(nowDate);
      date.setDate(date.getDate() + (weekOffset * 7));
      date.setHours(0, 0, 0, 0);
      
      const slug = generateWeeklySlug(date);
      
      try {
        const response = await axios.get(`${POLYMARKET_API}/markets`, {
          params: { slug },
          timeout: 5000
        });
        
        if (response.data && Array.isArray(response.data) && response.data.length > 0) {
          const market = response.data[0];
          const id = market.conditionId || market.condition_id || market.id;
          if (id && !seenIds.has(id)) {
            seenIds.add(id);
            allMarkets.push(market);
            weeklyMarkets.push(market);
          }
        }
        
        await new Promise(resolve => setTimeout(resolve, 50));
      } catch (error) {
        // Market doesn't exist for this week, continue
      }
    }
    
    // Strategy 1.8b: Search API for weekly BTC markets
    const weeklySearchQueries = [
      { query: 'bitcoin', active: true, limit: 500 },
      { query: 'btc', active: true, limit: 500 },
      { active: true, limit: 500 }
    ];
    
    for (const params of weeklySearchQueries) {
      try {
        const response = await axios.get(`${POLYMARKET_API}/markets`, {
          params,
          timeout: 10000
        });
        
        if (response.data && Array.isArray(response.data)) {
          for (const market of response.data) {
            const id = market.conditionId || market.condition_id || market.id;
            if (id && !seenIds.has(id)) {
              const question = (market.question || market.title || '').toLowerCase();
              const slug = (market.slug || '').toLowerCase();
              
              // Check if it's a weekly BTC market
              const isBTC = question.includes('bitcoin') || question.includes('btc') || slug.includes('bitcoin') || slug.includes('btc');
              const isWeekly = question.includes('november 24-30') || 
                              question.includes('december') ||
                              question.includes('weekly') ||
                              (question.includes('what price will') && question.includes('hit') && (question.includes('november') || question.includes('december'))) ||
                              slug.includes('weekly');
              
              if (isBTC && isWeekly) {
                seenIds.add(id);
                allMarkets.push(market);
                weeklyMarkets.push(market);
              }
            }
          }
        }
      } catch (err) {
        // Search failed, continue
      }
    }
    
    console.log(`[MarketMonitor] Found ${weeklyMarkets.length} BTC weekly markets`);
    
    // Strategy 1.9: Find BTC monthly markets
    // Monthly markets can have various formats:
    // - what-price-will-bitcoin-hit-in-{month}-{year}
    // - "What price will Bitcoin hit in November?"
    const monthlyMarkets = [];
    
    console.log('[MarketMonitor] Finding BTC monthly markets...');
    
    // Strategy 1.9a: Try slug pattern
    for (let monthOffset = -1; monthOffset <= 6; monthOffset++) {
      const date = new Date(nowDate);
      date.setMonth(date.getMonth() + monthOffset);
      date.setDate(1); // First day of month
      date.setHours(0, 0, 0, 0);
      
      const slug = generateMonthlySlug(date);
      
      try {
        const response = await axios.get(`${POLYMARKET_API}/markets`, {
          params: { slug },
          timeout: 5000
        });
        
        if (response.data && Array.isArray(response.data) && response.data.length > 0) {
          const market = response.data[0];
          const id = market.conditionId || market.condition_id || market.id;
          if (id && !seenIds.has(id)) {
            seenIds.add(id);
            allMarkets.push(market);
            monthlyMarkets.push(market);
          }
        }
        
        await new Promise(resolve => setTimeout(resolve, 50));
      } catch (error) {
        // Market doesn't exist for this month, continue
      }
    }
    
    // Strategy 1.9b: Search API for monthly BTC markets
    const monthlySearchQueries = [
      { query: 'bitcoin', active: true, limit: 500 },
      { query: 'btc', active: true, limit: 500 },
      { query: 'monthly', active: true, limit: 500 },
      { active: true, limit: 500 }
    ];
    
    for (const params of monthlySearchQueries) {
      try {
        const response = await axios.get(`${POLYMARKET_API}/markets`, {
          params,
          timeout: 10000
        });
        
        if (response.data && Array.isArray(response.data)) {
          for (const market of response.data) {
            const id = market.conditionId || market.condition_id || market.id;
            if (id && !seenIds.has(id)) {
              const question = (market.question || market.title || '').toLowerCase();
              const slug = (market.slug || '').toLowerCase();
              
              // Check if it's a monthly BTC market
              const isBTC = question.includes('bitcoin') || question.includes('btc') || slug.includes('bitcoin') || slug.includes('btc');
              const isMonthly = question.includes('what price will') && 
                               (question.includes('hit in november') || 
                                question.includes('hit in december') ||
                                question.includes('hit in january') ||
                                question.includes('hit in february') ||
                                question.includes('hit in march') ||
                                question.includes('hit in april') ||
                                question.includes('hit in may') ||
                                question.includes('hit in june') ||
                                question.includes('hit in july') ||
                                question.includes('hit in august') ||
                                question.includes('hit in september') ||
                                question.includes('hit in october')) ||
                               slug.includes('monthly') ||
                               slug.includes('what-price-will-bitcoin-hit-in-');
              
              if (isBTC && isMonthly) {
                seenIds.add(id);
                allMarkets.push(market);
                monthlyMarkets.push(market);
              }
            }
          }
        }
      } catch (err) {
        // Search failed, continue
      }
    }
    
    console.log(`[MarketMonitor] Found ${monthlyMarkets.length} BTC monthly markets`);
    
    // Strategy 2: Multiple search strategies for other BTC markets
    const searchParams = [
      { active: true, limit: 500 },
      { query: 'BTC', active: true, limit: 500 },
      { query: 'Bitcoin', active: true, limit: 500 },
      { query: 'btc', active: true, limit: 500 },
      { query: '15m', active: true, limit: 500 },
      { query: 'updown', active: true, limit: 500 },
      { active: true, limit: 500, offset: 500 }
    ];
    
    for (const params of searchParams) {
      try {
        const response = await axios.get(`${POLYMARKET_API}/markets`, {
          params,
          timeout: 10000
        });
        
        if (response.data && Array.isArray(response.data)) {
          for (const market of response.data) {
            const id = market.conditionId || market.condition_id || market.id;
            if (id && !seenIds.has(id)) {
              seenIds.add(id);
              allMarkets.push(market);
            }
          }
        }
      } catch (err) {
        console.warn(`[MarketMonitor] Search attempt failed:`, err.message);
      }
    }
    
    // Filter for BTC-related markets and prioritize live ones
    const now = Date.now();
    const btcMarkets = allMarkets.filter(market => {
      const title = (market.question || market.title || '').toLowerCase();
      const slug = (market.slug || '').toLowerCase();
      
      // Must be BTC-related
      const isBTC = title.includes('btc') || 
                    title.includes('bitcoin') ||
                    slug.includes('btc') ||
                    slug.includes('bitcoin');
      
      if (!isBTC) return false;
      
      // Must be active
      if (market.active === false) return false;
      
      return true; // Include all active BTC markets (we'll sort by live status)
    });
    
    // Separate live and expired markets
    const liveMarkets = [];
    const expiredMarkets = [];
    
    btcMarkets.forEach(market => {
      const endDate = market.end_date_iso || market.endDate;
      if (endDate) {
        const endTime = new Date(endDate).getTime();
        if (endTime > now) {
          liveMarkets.push(market);
        } else {
          expiredMarkets.push(market);
        }
      } else {
        // No end date - assume live
        liveMarkets.push(market);
      }
    });
    
    // Prioritize live markets, then sort by end date (soonest first)
    liveMarkets.sort((a, b) => {
      const aEnd = new Date(a.end_date_iso || a.endDate || 0).getTime();
      const bEnd = new Date(b.end_date_iso || b.endDate || 0).getTime();
      return aEnd - bEnd;
    });
    
    // Combine: live markets first, then expired
    const sortedMarkets = [...liveMarkets, ...expiredMarkets];
    
    console.log(`[MarketMonitor] Found ${sortedMarkets.length} BTC markets (${liveMarkets.length} live, ${expiredMarkets.length} expired)`);
    
    // Log sample of live markets for debugging
    if (liveMarkets.length > 0) {
      console.log(`[MarketMonitor] Sample live markets:`);
      liveMarkets.slice(0, 3).forEach(m => {
        const title = (m.question || m.title || '').substring(0, 50);
        const slug = m.slug || 'N/A';
        console.log(`  - ${title}... (slug: ${slug})`);
      });
    }
    
    return sortedMarkets;
    
  } catch (error) {
    console.error('[MarketMonitor] Error finding BTC markets:', error.message);
    return [];
  }
}

/**
 * Get comprehensive data for all BTC markets
 */
async function getAllBTCMarketData() {
  const markets = await findAllBTCMarkets();
  const marketData = [];
  
  console.log(`[MarketMonitor] Processing ${markets.length} markets...`);
  
  for (let i = 0; i < markets.length; i++) {
    const market = markets[i];
    try {
      const data = await getMarketData(market);
      if (data) {
        marketData.push(data);
      }
      
      // Log progress every 10 markets
      if ((i + 1) % 10 === 0) {
        console.log(`[MarketMonitor] Processed ${i + 1}/${markets.length} markets...`);
      }
      
      // Small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 100));
    } catch (error) {
      console.warn(`[MarketMonitor] Error processing market ${market.condition_id || market.id}:`, error.message);
    }
  }
  
  return marketData;
}

/**
 * Market Monitor Class - Continuously monitors BTC markets
 */
class BTCMarketMonitor {
  constructor() {
    this.markets = new Map(); // conditionId -> market data
    this.running = false;
    this.updateInterval = null;
    this.updateFrequency = 30000; // 30 seconds default
    this.onUpdateCallback = null;
  }
  
  /**
   * Start monitoring
   */
  async start(updateFrequencyMs = 30000) {
    if (this.running) {
      console.warn('[MarketMonitor] Already running');
      return;
    }
    
    this.running = true;
    this.updateFrequency = updateFrequencyMs;
    
    console.log(`[MarketMonitor] Starting BTC market monitor (update every ${updateFrequencyMs/1000}s)`);
    
    // Initial update
    await this.update();
    
    // Set up periodic updates
    this.updateInterval = setInterval(() => {
      this.update();
    }, updateFrequencyMs);
  }
  
  /**
   * Stop monitoring
   */
  stop() {
    if (!this.running) return;
    
    this.running = false;
    if (this.updateInterval) {
      clearInterval(this.updateInterval);
      this.updateInterval = null;
    }
    console.log('[MarketMonitor] Stopped');
  }
  
  /**
   * Update market data
   */
  async update() {
    if (!this.running) return;
    
    try {
      console.log('[MarketMonitor] Updating market data...');
      const marketData = await getAllBTCMarketData();
      
      // Update internal map
      for (const data of marketData) {
        this.markets.set(data.marketId, data);
      }
      
      // Remove expired markets
      for (const [id, data] of this.markets.entries()) {
        if (data.timeRemaining && data.timeRemaining.expired) {
          this.markets.delete(id);
        }
      }
      
      console.log(`[MarketMonitor] Updated ${marketData.length} markets (${this.markets.size} total tracked)`);
      
      // Call callback if set
      if (this.onUpdateCallback) {
        this.onUpdateCallback(marketData);
      }
      
      return marketData;
    } catch (error) {
      console.error('[MarketMonitor] Error updating markets:', error.message);
      return [];
    }
  }
  
  /**
   * Get all tracked markets
   */
  getAllMarkets() {
    return Array.from(this.markets.values());
  }
  
  /**
   * Get market by ID
   */
  getMarket(marketId) {
    return this.markets.get(marketId);
  }
  
  /**
   * Get live markets (not expired)
   */
  getLiveMarkets() {
    return Array.from(this.markets.values()).filter(m => 
      !m.timeRemaining || !m.timeRemaining.expired
    );
  }
  
  /**
   * Set callback for market updates
   */
  onUpdate(callback) {
    this.onUpdateCallback = callback;
  }
}

/**
 * Find BTC markets by specific timeframe
 * @param {string} timeframe - '15m', '1h', '4h', 'daily', 'weekly', 'monthly'
 * @returns {Promise<Array>} Array of markets for the specified timeframe
 */
async function findMarketsByTimeframe(timeframe) {
  const now = Date.now();
  const nowUnix = Math.floor(Date.now() / 1000);
  const nowDate = new Date();
  const markets = [];
  const seenIds = new Set();
  
  try {
    if (timeframe === '15m') {
      // BTC-15m markets: btc-updown-15m-{timestamp}
      const fifteenMinutes = 15 * 60;
      console.log('[MarketMonitor] Finding BTC-15m markets...');
      
      for (let i = -8; i < 24; i++) {
        const intervalTimestamp = Math.floor(nowUnix / fifteenMinutes) * fifteenMinutes - (i * fifteenMinutes);
        const slug = `btc-updown-15m-${intervalTimestamp}`;
        
        try {
          const response = await axios.get(`${POLYMARKET_API}/markets`, {
            params: { slug },
            timeout: 5000
          });
          
          if (response.data && Array.isArray(response.data) && response.data.length > 0) {
            const market = response.data[0];
            const id = market.conditionId || market.condition_id || market.id;
            if (id && !seenIds.has(id)) {
              seenIds.add(id);
              markets.push(market);
            }
          }
          await new Promise(resolve => setTimeout(resolve, 50));
        } catch (error) {
          // Market doesn't exist, continue
        }
      }
      
    } else if (timeframe === '1h') {
      // Hourly markets: bitcoin-up-or-down-{month}-{day}-{hour}{am/pm}-et
      console.log('[MarketMonitor] Finding BTC hourly markets...');
      
      for (let dayOffset = 0; dayOffset <= 1; dayOffset++) {
        const date = new Date(nowDate);
        date.setDate(date.getDate() + dayOffset);
        date.setHours(0, 0, 0, 0);
        
        for (let h = 0; h < 24; h++) {
          const testDate = new Date(date);
          testDate.setHours(h, 0, 0, 0);
          const slug = generateHourlySlug(testDate, h);
          
          try {
            const response = await axios.get(`${POLYMARKET_API}/markets`, {
              params: { slug },
              timeout: 5000
            });
            
            if (response.data && Array.isArray(response.data) && response.data.length > 0) {
              const market = response.data[0];
              const id = market.conditionId || market.condition_id || market.id;
              if (id && !seenIds.has(id)) {
                seenIds.add(id);
                markets.push(market);
              }
            }
            await new Promise(resolve => setTimeout(resolve, 50));
          } catch (error) {
            // Market doesn't exist, continue
          }
        }
      }
      
    } else if (timeframe === '4h') {
      // 4h markets: btc-updown-4h-{timestamp}
      console.log('[MarketMonitor] Finding BTC-4h markets...');
      const fourHours = 4 * 60 * 60;
      const etOffset = 5 * 60 * 60;
      const nowET = nowUnix - etOffset;
      const current4hIntervalET = Math.floor(nowET / fourHours) * fourHours;
      
      for (let i = -2; i < 10; i++) {
        const intervalTimestampET = current4hIntervalET - (i * fourHours);
        const intervalTimestampUTC = intervalTimestampET + etOffset;
        const slug = generate4hSlug(intervalTimestampUTC);
        
        try {
          const response = await axios.get(`${POLYMARKET_API}/markets`, {
            params: { slug },
            timeout: 5000
          });
          
          if (response.data && Array.isArray(response.data) && response.data.length > 0) {
            const market = response.data[0];
            const id = market.conditionId || market.condition_id || market.id;
            if (id && !seenIds.has(id)) {
              seenIds.add(id);
              markets.push(market);
            }
          }
          await new Promise(resolve => setTimeout(resolve, 50));
        } catch (error) {
          // Market doesn't exist, continue
        }
      }
      
    } else if (timeframe === 'daily') {
      // Daily markets: bitcoin-up-or-down-on-{month}-{day}
      console.log('[MarketMonitor] Finding BTC daily markets...');
      
      for (let dayOffset = 0; dayOffset <= 7; dayOffset++) {
        const date = new Date(nowDate);
        date.setDate(date.getDate() + dayOffset);
        date.setHours(0, 0, 0, 0);
        const slug = generateDailySlug(date);
        
        try {
          const response = await axios.get(`${POLYMARKET_API}/markets`, {
            params: { slug },
            timeout: 5000
          });
          
          if (response.data && Array.isArray(response.data) && response.data.length > 0) {
            const market = response.data[0];
            const id = market.conditionId || market.condition_id || market.id;
            if (id && !seenIds.has(id)) {
              seenIds.add(id);
              markets.push(market);
            }
          }
          await new Promise(resolve => setTimeout(resolve, 50));
        } catch (error) {
          // Market doesn't exist, continue
        }
      }
      
    } else if (timeframe === 'weekly') {
      // Weekly markets: bitcoin-above-on-{month}-{day}
      console.log('[MarketMonitor] Finding BTC weekly markets...');
      
      for (let weekOffset = 0; weekOffset <= 8; weekOffset++) {
        const date = new Date(nowDate);
        date.setDate(date.getDate() + (weekOffset * 7));
        date.setHours(0, 0, 0, 0);
        const slug = generateWeeklySlug(date);
        
        try {
          const response = await axios.get(`${POLYMARKET_API}/markets`, {
            params: { slug },
            timeout: 5000
          });
          
          if (response.data && Array.isArray(response.data) && response.data.length > 0) {
            const market = response.data[0];
            const id = market.conditionId || market.condition_id || market.id;
            if (id && !seenIds.has(id)) {
              seenIds.add(id);
              markets.push(market);
            }
          }
          await new Promise(resolve => setTimeout(resolve, 50));
        } catch (error) {
          // Market doesn't exist, continue
        }
      }
      
    } else if (timeframe === 'monthly') {
      // Monthly markets: what-price-will-bitcoin-hit-in-{month}-{year}
      console.log('[MarketMonitor] Finding BTC monthly markets...');
      
      for (let monthOffset = -1; monthOffset <= 6; monthOffset++) {
        const date = new Date(nowDate);
        date.setMonth(date.getMonth() + monthOffset);
        date.setDate(1);
        date.setHours(0, 0, 0, 0);
        const slug = generateMonthlySlug(date);
        
        try {
          const response = await axios.get(`${POLYMARKET_API}/markets`, {
            params: { slug },
            timeout: 5000
          });
          
          if (response.data && Array.isArray(response.data) && response.data.length > 0) {
            const market = response.data[0];
            const id = market.conditionId || market.condition_id || market.id;
            if (id && !seenIds.has(id)) {
              seenIds.add(id);
              markets.push(market);
            }
          }
          await new Promise(resolve => setTimeout(resolve, 50));
        } catch (error) {
          // Market doesn't exist, continue
        }
      }
    }
    
    // Filter for live markets only
    const liveMarkets = markets.filter(market => {
      const endDate = market.end_date_iso || market.endDate;
      if (endDate) {
        return new Date(endDate).getTime() > now;
      }
      return market.active !== false;
    });
    
    // Sort by end date (soonest first)
    liveMarkets.sort((a, b) => {
      const aEnd = new Date(a.end_date_iso || a.endDate || 0).getTime();
      const bEnd = new Date(b.end_date_iso || b.endDate || 0).getTime();
      return aEnd - bEnd;
    });
    
    console.log(`[MarketMonitor] Found ${liveMarkets.length} live ${timeframe} BTC markets`);
    return liveMarkets;
    
  } catch (error) {
    console.error(`[MarketMonitor] Error finding ${timeframe} markets:`, error.message);
    return [];
  }
}

module.exports = {
  findAllBTCMarkets,
  getAllBTCMarketData,
  getMarketData,
  BTCMarketMonitor,
  parseStrikePrice,
  parseMarketPeriod,
  calculateTimeRemaining,
  extractTokenIds,
  findMarketsByTimeframe
};

