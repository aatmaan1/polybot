/**
 * MODULE 3: Market discovery
 * Finds BTC-15m live markets (the only correct way)
 */

const axios = require('axios');
const { getUrl } = require('../utils/config');
const { get15mIntervalStart } = require('../utils/time');
const { mapMarket } = require('./mapper');

const POLYMARKET_API = 'https://gamma-api.polymarket.com';

/**
 * Parse time from market question/title
 * Looks for patterns like "15:00", "15:15", "3:00 PM", etc.
 */
function parseMarketTime(marketQuestion) {
  if (!marketQuestion) return null;
  
  const question = marketQuestion.toLowerCase();
  
  // Try to extract time patterns
  // Common formats: "Will BTC be above $X at 15:00 UTC?", "BTC 15:15", etc.
  const timePatterns = [
    /(\d{1,2}):(\d{2})/g,  // HH:MM format
    /(\d{1,2})\s*(am|pm)/gi, // 3 PM format
  ];
  
  for (const pattern of timePatterns) {
    const matches = question.match(pattern);
    if (matches && matches.length > 0) {
      return matches[0]; // Return first match
    }
  }
  
  return null;
}

/**
 * Check if market matches current 15-minute interval
 */
function matchesCurrentInterval(market, currentIntervalStart) {
  if (!market.endDate) return false;
  
  const endDate = new Date(market.endDate);
  const intervalStart = new Date(currentIntervalStart);
  const intervalEnd = new Date(currentIntervalStart + 15 * 60 * 1000);
  
  // Market should end within the current 15-minute window
  return endDate >= intervalStart && endDate <= intervalEnd;
}

/**
 * Search for BTC-15m markets
 * Looks for markets matching BTC price prediction for 15-minute intervals
 */
async function findBTC15mMarkets() {
  try {
    // Strategy 1: Find BTC-15m markets by slug pattern (most reliable)
    // BTC-15m markets use format: btc-updown-15m-{timestamp}
    const nowUnix = Math.floor(Date.now() / 1000);
    const fifteenMinutes = 15 * 60;
    const btc15mMarkets = [];
    const seenIds = new Set();
    
    // Check current and next few intervals
    for (let i = 0; i < 8; i++) {
      const intervalTimestamp = Math.floor(nowUnix / fifteenMinutes) * fifteenMinutes - (i * fifteenMinutes);
      const slug = `btc-updown-15m-${intervalTimestamp}`;
      
      try {
        const response = await axios.get(`${POLYMARKET_API}/markets`, {
          params: { slug: slug },
          timeout: 5000
        });
        
        // Response can be an array or a single object
        let markets = [];
        if (Array.isArray(response.data)) {
          markets = response.data;
        } else if (response.data && typeof response.data === 'object') {
          markets = [response.data];
        }
        
        if (markets.length > 0) {
          const market = markets[0];
          const id = market.conditionId || market.condition_id || market.id;
          if (id && !seenIds.has(id)) {
            seenIds.add(id);
            btc15mMarkets.push(market);
          }
        }
        
        // Small delay to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 100));
      } catch (error) {
        // Market doesn't exist for this timestamp, continue
        if (error.response && error.response.status !== 404) {
          console.warn(`[Gamma] Error checking slug ${slug}:`, error.message);
        }
      }
    }
    
    // Strategy 2: Fallback to search if slug pattern didn't find markets
    let allMarkets = [...btc15mMarkets];
    
    if (btc15mMarkets.length === 0) {
      const searchParams = [
        { active: true, limit: 200 },
        { query: 'BTC', active: true, limit: 100 }
      ];
      
      for (const params of searchParams) {
        try {
          const response = await axios.get(`${POLYMARKET_API}/markets`, {
            params,
            timeout: 5000
          });
          
          if (response.data && Array.isArray(response.data)) {
            allMarkets = allMarkets.concat(response.data);
          }
        } catch (err) {
          console.warn(`[Gamma] Search attempt failed:`, err.message);
        }
      }
    }
    
    // Remove duplicates by condition_id
    const uniqueMarkets = [];
    for (const market of allMarkets) {
      const id = market.condition_id || market.conditionId || market.id;
      if (id && !seenIds.has(id)) {
        seenIds.add(id);
        uniqueMarkets.push(market);
      }
    }
    
    // Filter for BTC-15m markets (if using fallback search)
    const now = Date.now();
    const btcMarkets = uniqueMarkets.filter(market => {
      // Must be active
      if (market.active === false) return false;
      
      // Must not be expired
      const endDate = market.end_date_iso || market.endDate || market.end_date;
      if (endDate) {
        const endTime = new Date(endDate).getTime();
        if (endTime < now) return false; // Expired
      }
      
      const slug = (market.slug || '').toLowerCase();
      
      // Prioritize btc-updown-15m slug pattern
      if (slug.includes('btc-updown-15m')) {
        return true;
      }
      
      // Fallback: check for BTC and 15m indicators
      const title = (market.question || market.title || '').toLowerCase();
      const isBTC = title.includes('btc') || slug.includes('btc');
      const is15m = slug.includes('15m') || slug.includes('15-minute');
      
      return isBTC && is15m;
    });

    return btcMarkets.map(mapMarket);
  } catch (error) {
    console.error('[Gamma] Error finding BTC-15m markets:', error.message);
    return [];
  }
}

/**
 * Find the current active BTC-15m market for the current 15-minute interval
 */
async function findCurrentBTC15mMarket() {
  try {
  const markets = await findBTC15mMarkets();
  
  if (markets.length === 0) {
      console.warn('[Gamma] No BTC-15m markets found');
    return null;
  }

  // Get current 15-minute interval start
  const currentIntervalStart = get15mIntervalStart();
    const currentIntervalEnd = currentIntervalStart + (15 * 60 * 1000);
  
  // Try to find market matching current interval
    // First, try exact time match
    let currentMarket = markets.find(market => {
      if (!market.active) return false;
      return matchesCurrentInterval(market, currentIntervalStart);
    });
    
    // If no exact match, find market that ends soonest (closest to current interval)
    if (!currentMarket) {
      const now = Date.now();
      const sortedMarkets = markets
        .filter(m => m.active && m.endDate)
        .map(m => ({
          ...m,
          endTime: new Date(m.endDate).getTime(),
          timeDiff: Math.abs(new Date(m.endDate).getTime() - currentIntervalEnd)
        }))
        .filter(m => m.endTime > now && m.endTime < now + (30 * 60 * 1000)) // Within next 30 min
        .sort((a, b) => a.timeDiff - b.timeDiff);
      
      currentMarket = sortedMarkets[0] || null;
    }
    
    // Fallback: return first active, non-expired market with btc-updown-15m pattern
    if (!currentMarket) {
      const now = Date.now();
      currentMarket = markets.find(m => {
        if (!m.active) return false;
        // Must not be expired
        const endDate = m.end_date_iso || m.endDate || m.end_date;
        if (endDate) {
          const endTime = new Date(endDate).getTime();
          if (endTime < now) return false;
        }
        // Prefer btc-updown-15m markets
        const slug = (m.slug || '').toLowerCase();
        return slug.includes('btc-updown-15m');
      }) || markets.find(m => {
        // If no btc-updown-15m found, get any active non-expired market
        if (!m.active) return false;
        const endDate = m.end_date_iso || m.endDate || m.end_date;
        if (endDate) {
          const endTime = new Date(endDate).getTime();
          return endTime > now;
        }
        return true;
      });
    }
    
    if (currentMarket) {
      console.log(`[Gamma] Found market: ${currentMarket.question} (ID: ${currentMarket.id})`);
      
      // Extract token IDs by fetching full market data via slug
      if (currentMarket.slug) {
        try {
          const marketWithTokenIds = await getMarketBySlug(currentMarket.slug);
          if (marketWithTokenIds) {
            // Merge token ID data into current market object
            currentMarket.upTokenId = marketWithTokenIds.upTokenId;
            currentMarket.downTokenId = marketWithTokenIds.downTokenId;
            currentMarket.upTokenIndex = marketWithTokenIds.upTokenIndex;
            currentMarket.downTokenIndex = marketWithTokenIds.downTokenIndex;
            currentMarket.clobTokenIds = marketWithTokenIds.tokenIds || marketWithTokenIds.clobTokenIds;
            
            if (currentMarket.upTokenId && currentMarket.downTokenId) {
              console.log(`[Gamma] Extracted token IDs - UP: ${currentMarket.upTokenId.substring(0, 20)}..., DOWN: ${currentMarket.downTokenId.substring(0, 20)}...`);
            } else {
              console.warn(`[Gamma] Token IDs not found for market: ${currentMarket.slug}`);
            }
          }
        } catch (error) {
          console.warn(`[Gamma] Failed to extract token IDs: ${error.message}`);
        }
      }
    }
    
    return currentMarket || null;
  } catch (error) {
    console.error('[Gamma] Error finding current BTC-15m market:', error.message);
    return null;
  }
}

/**
 * Get market by condition ID
 */
async function getMarketById(conditionId) {
  try {
    const response = await axios.get(`${POLYMARKET_API}/markets/${conditionId}`);
    return mapMarket(response.data);
  } catch (error) {
    console.error('[Gamma] Error fetching market:', error.message);
    return null;
  }
}

/**
 * Get market by slug and extract token IDs
 * Returns market data with parsed clobTokenIds
 * @param {string} slug - Market slug (e.g., "btc-updown-15m-1764272700")
 * @returns {Promise<object|null>} Market object with tokenIds array and upTokenId/downTokenId
 */
async function getMarketBySlug(slug) {
  try {
    const response = await axios.get(`${POLYMARKET_API}/markets/slug/${slug}`, {
      timeout: 5000
    });
    
    if (!response.data) {
      console.warn('[Gamma] No data returned for slug:', slug);
      return null;
    }

    const market = response.data;
    
    // Extract clobTokenIds (can be JSON string, comma-separated string, or array)
    let tokenIds = [];
    if (market.clobTokenIds) {
      if (typeof market.clobTokenIds === 'string') {
        // Try parsing as JSON first (e.g., '["token1", "token2"]')
        try {
          const parsed = JSON.parse(market.clobTokenIds);
          if (Array.isArray(parsed)) {
            tokenIds = parsed;
          } else {
            // Handle comma-separated string
            tokenIds = market.clobTokenIds.split(',').map(t => t.trim().replace(/^["\[]|["\]]$/g, '')).filter(t => t);
          }
        } catch (e) {
          // Not JSON, treat as comma-separated string
          // Remove brackets and quotes if present
          const cleaned = market.clobTokenIds.replace(/^[\s\["]+|[\s"\]]+$/g, '');
          tokenIds = cleaned.split(',').map(t => t.trim().replace(/^["\[]|["\]]$/g, '')).filter(t => t);
        }
      } else if (Array.isArray(market.clobTokenIds)) {
        tokenIds = market.clobTokenIds;
      }
    }

    // Determine which token index (0 or 1) is UP and which is DOWN
    // CLOB API uses indices (0, 1), not the actual ERC1155 token IDs
    // Check shortOutcomes or outcomes to determine order
    const shortOutcomes = market.shortOutcomes || market.outcomes || [];
    let upTokenIndex = null;
    let downTokenIndex = null;

    if (tokenIds.length >= 2) {
      // Check if first outcome is UP
      const firstOutcome = (shortOutcomes[0] || '').toLowerCase();
      if (firstOutcome.includes('up') || firstOutcome.includes('yes')) {
        upTokenIndex = 0;  // First token (index 0) is UP
        downTokenIndex = 1; // Second token (index 1) is DOWN
      } else {
        // Assume first is UP by default for BTC up/down markets
        upTokenIndex = 0;
        downTokenIndex = 1;
      }
    }

    return {
      ...mapMarket(market),
      conditionId: market.condition_id || market.id,
      tokenIds: tokenIds, // Actual ERC1155 token IDs
      upTokenId: tokenIds[upTokenIndex] || null, // Actual token ID for UP
      downTokenId: tokenIds[downTokenIndex] || null, // Actual token ID for DOWN
      upTokenIndex: upTokenIndex, // Index (0 or 1) for CLOB API
      downTokenIndex: downTokenIndex, // Index (0 or 1) for CLOB API
      shortOutcomes: shortOutcomes
    };
  } catch (error) {
    console.error('[Gamma] Error fetching market by slug:', error.message);
    return null;
  }
}

module.exports = {
  findBTC15mMarkets,
  findCurrentBTC15mMarket,
  getMarketById,
  getMarketBySlug
};

