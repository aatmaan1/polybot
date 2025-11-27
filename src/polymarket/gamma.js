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
    // Search for BTC-related markets with multiple attempts
    let allMarkets = [];
    
    // Try different search strategies
    const searchParams = [
      { active: true, limit: 200 },
      { active: true, limit: 200, offset: 200 },
      { query: 'BTC', active: true, limit: 100 },
      { query: 'Bitcoin', active: true, limit: 100 }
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
    
    // Remove duplicates by condition_id
    const uniqueMarkets = [];
    const seenIds = new Set();
    for (const market of allMarkets) {
      const id = market.condition_id || market.id;
      if (id && !seenIds.has(id)) {
        seenIds.add(id);
        uniqueMarkets.push(market);
      }
    }
    
    // Filter for BTC-15m markets
    // Look for markets with "BTC" or "Bitcoin" and "15m" or "15 minute" in title
    const btcMarkets = uniqueMarkets.filter(market => {
      const title = (market.question || market.title || '').toLowerCase();
      const slug = (market.slug || '').toLowerCase();
      
      const isBTC = title.includes('btc') || title.includes('bitcoin') || 
                    slug.includes('btc') || slug.includes('bitcoin');
      
      const is15m = title.includes('15m') || title.includes('15 minute') || 
                     title.includes('15-min') || title.includes('15 min') ||
                     slug.includes('15m');
      
      // Also check if it's a price prediction market
      const isPriceMarket = title.includes('above') || title.includes('below') ||
                           title.includes('>') || title.includes('<') ||
                           title.includes('higher') || title.includes('lower');
      
      return isBTC && (is15m || isPriceMarket) && market.active !== false;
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
    
    // Fallback: return first active market
    if (!currentMarket) {
      currentMarket = markets.find(m => m.active) || markets[0];
    }
    
    if (currentMarket) {
      console.log(`[Gamma] Found market: ${currentMarket.question} (ID: ${currentMarket.id})`);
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

