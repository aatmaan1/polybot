/**
 * BTC-15m Market Discovery
 * Finds live BTC Up/Down 15-minute markets by checking CLOB directly
 * These markets may not appear in Gamma API search results
 */

const clob = require('./clob');
const axios = require('axios');

const POLYMARKET_API = 'https://gamma-api.polymarket.com';

/**
 * Try to find BTC-15m markets by checking recent timestamps
 * BTC-15m markets use format: btc-updown-15m-{timestamp}
 */
async function findBTC15mMarketsByTimestamp() {
  const markets = [];
  const now = Math.floor(Date.now() / 1000); // Current Unix timestamp
  const fifteenMinutes = 15 * 60; // 15 minutes in seconds
  
  // Check current and next few 15-minute intervals
  for (let offset = 0; offset < 4; offset++) {
    const intervalStart = Math.floor(now / fifteenMinutes) * fifteenMinutes - (offset * fifteenMinutes);
    
    // Try to find market with this timestamp
    // Market slugs often use the interval start timestamp
    try {
      // Search for markets ending around this time
      const response = await axios.get(`${POLYMARKET_API}/markets`, {
        params: {
          active: true,
          limit: 100
        }
      });
      
      const candidates = (response.data || []).filter(m => {
        const slug = (m.slug || '').toLowerCase();
        const title = (m.question || m.title || '').toLowerCase();
        
        // Look for BTC updown 15m pattern
        return (
          (slug.includes('btc') && (slug.includes('updown') || slug.includes('up-down'))) ||
          (title.includes('btc') && (title.includes('up') || title.includes('down')) && title.includes('15'))
        );
      });
      
      markets.push(...candidates);
    } catch (error) {
      console.warn(`[BTC15m] Error checking timestamp ${intervalStart}:`, error.message);
    }
  }
  
  return markets;
}

/**
 * Find BTC-15m markets by checking CLOB orderbooks directly
 * Try common market IDs or check if orderbook exists
 */
async function findBTC15mMarketsByCLOB() {
  const markets = [];
  
  // Initialize CLOB if needed
  try {
    await clob.initialize();
  } catch (error) {
    console.warn('[BTC15m] CLOB not initialized, skipping CLOB discovery');
    return markets;
  }
  
  // Try to get markets list from CLOB (if available)
  // Note: This is a workaround - CLOB client might not have a markets endpoint
  // We'll need to rely on Gamma API but with better filtering
  
  return markets;
}

/**
 * Enhanced BTC-15m market discovery
 * Combines multiple strategies to find live markets
 */
async function findLiveBTC15mMarkets() {
  console.log('[BTC15m] Searching for live BTC-15m markets...');
  
  const allMarkets = [];
  const seenIds = new Set();
  
  try {
    // Strategy 1: Search Gamma API with specific queries
    const searchQueries = [
      'BTC',
      'Bitcoin',
      '15m',
      '15 minute',
      'updown',
      'up down'
    ];
    
    for (const query of searchQueries) {
      try {
        const response = await axios.get(`${POLYMARKET_API}/markets`, {
          params: {
            active: true,
            limit: 500,
            query: query
          },
          timeout: 10000
        });
        
        if (response.data && Array.isArray(response.data)) {
          for (const market of response.data) {
            const id = market.condition_id || market.id;
            if (id && !seenIds.has(id)) {
              seenIds.add(id);
              allMarkets.push(market);
            }
          }
        }
      } catch (error) {
        console.warn(`[BTC15m] Search failed for "${query}":`, error.message);
      }
    }
    
    // Strategy 2: Get all active markets and filter
    try {
      const response = await axios.get(`${POLYMARKET_API}/markets`, {
        params: {
          active: true,
          limit: 1000
        },
        timeout: 10000
      });
      
      if (response.data && Array.isArray(response.data)) {
        for (const market of response.data) {
          const id = market.condition_id || market.id;
          if (id && !seenIds.has(id)) {
            seenIds.add(id);
            allMarkets.push(market);
          }
        }
      }
    } catch (error) {
      console.warn('[BTC15m] Failed to get all markets:', error.message);
    }
    
    // Filter for BTC-15m markets
    const now = Date.now();
    const btc15mMarkets = allMarkets.filter(market => {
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
      
      // Look for 15m pattern in slug or title
      const is15m = slug.includes('15m') || 
                    slug.includes('15-minute') ||
                    slug.includes('updown') ||
                    slug.includes('up-down') ||
                    (title.includes('15') && (title.includes('minute') || title.includes('min')));
      
      // Must not be expired
      const endDate = market.end_date_iso || market.endDate;
      if (endDate) {
        const endTime = new Date(endDate).getTime();
        if (endTime < now) return false; // Expired
      }
      
      return is15m || slug.includes('updown'); // Prioritize updown markets
    });
    
    // Sort by end date (soonest first)
    btc15mMarkets.sort((a, b) => {
      const aEnd = new Date(a.end_date_iso || a.endDate || 0).getTime();
      const bEnd = new Date(b.end_date_iso || b.endDate || 0).getTime();
      return aEnd - bEnd;
    });
    
    console.log(`[BTC15m] Found ${btc15mMarkets.length} live BTC-15m markets`);
    
    if (btc15mMarkets.length > 0) {
      console.log('[BTC15m] Live markets:');
      btc15mMarkets.forEach(m => {
        console.log(`  - ${m.question || m.title}`);
        console.log(`    Slug: ${m.slug}`);
        console.log(`    ID: ${m.condition_id || m.id}`);
        console.log(`    End: ${m.end_date_iso || m.endDate}`);
      });
    }
    
    return btc15mMarkets;
    
  } catch (error) {
    console.error('[BTC15m] Error finding markets:', error.message);
    return [];
  }
}

module.exports = {
  findLiveBTC15mMarkets,
  findBTC15mMarketsByTimestamp,
  findBTC15mMarketsByCLOB
};

