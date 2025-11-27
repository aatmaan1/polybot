/**
 * MODULE 3: Odds extraction
 * Extracts mid-price probability: pm_up = (bid + ask) / 2
 */

const { mapOrderbook } = require('./mapper');
const { getMarketBySlug } = require('./gamma');
const clob = require('./clob');

/**
 * Extract mid-price probability from orderbook
 * @param {object} orderbook - Unified orderbook format
 * @returns {number|null} Mid-price probability (0-1)
 */
function extractMidPrice(orderbook) {
  if (!orderbook || !orderbook.bids || !orderbook.asks) {
    return null;
  }

  if (!Array.isArray(orderbook.bids) || orderbook.bids.length === 0) {
    return null;
  }

  if (!Array.isArray(orderbook.asks) || orderbook.asks.length === 0) {
    return null;
  }

  const bestBid = orderbook.bids[0];
  const bestAsk = orderbook.asks[0];

  if (!bestBid || !bestAsk) {
    return null;
  }

  // Ensure we have valid price values
  const bidPrice = typeof bestBid === 'object' ? bestBid.price : bestBid;
  const askPrice = typeof bestAsk === 'object' ? bestAsk.price : bestAsk;

  if (typeof bidPrice !== 'number' || typeof askPrice !== 'number' ||
      isNaN(bidPrice) || isNaN(askPrice) || bidPrice <= 0 || askPrice <= 0) {
    return null;
  }

  // Mid price = average of best bid and ask
  const midPrice = (bidPrice + askPrice) / 2;
  
  // Validate probability is between 0 and 1
  if (midPrice < 0 || midPrice > 1) {
    console.warn('[Odds] Mid price out of range:', midPrice, { bidPrice, askPrice });
    return Math.max(0, Math.min(1, midPrice)); // Clamp to valid range
  }
  
  return midPrice;
}

/**
 * Extract probability for "UP" outcome from orderbook
 * Assumes orderbook has "YES" or "UP" outcome
 */
function extractUpProbability(orderbook) {
  return extractMidPrice(orderbook);
}

/**
 * Extract probability for "DOWN" outcome from orderbook
 */
function extractDownProbability(orderbook) {
  const upProb = extractUpProbability(orderbook);
  return upProb !== null ? 1 - upProb : null;
}

/**
 * Get best bid and ask prices
 */
function getBestBidAsk(orderbook) {
  if (!orderbook || !orderbook.bids || !orderbook.asks) {
    return { bid: null, ask: null, bidSize: null, askSize: null };
  }

  if (!Array.isArray(orderbook.bids) || orderbook.bids.length === 0) {
    return { bid: null, ask: null, bidSize: null, askSize: null };
  }

  if (!Array.isArray(orderbook.asks) || orderbook.asks.length === 0) {
    return { bid: null, ask: null, bidSize: null, askSize: null };
  }

  const bestBid = orderbook.bids[0];
  const bestAsk = orderbook.asks[0];

  const bidPrice = typeof bestBid === 'object' ? bestBid.price : bestBid;
  const askPrice = typeof bestAsk === 'object' ? bestAsk.price : bestAsk;
  const bidSize = typeof bestBid === 'object' ? bestBid.size : null;
  const askSize = typeof bestAsk === 'object' ? bestAsk.size : null;

  return {
    bid: bidPrice || null,
    ask: askPrice || null,
    bidSize: bidSize || null,
    askSize: askSize || null
  };
}

/**
 * Get live odds from a market slug
 * This is the main function to get live odds for UP and DOWN tokens
 * @param {string} slug - Market slug (e.g., "btc-updown-15m-1764272700")
 * @returns {Promise<object|null>} Object with odds, bestBidAsk, orderbooks, and market info
 */
async function getLiveOddsFromSlug(slug) {
  try {
    // Step 1: Get market data and extract token IDs
    const market = await getMarketBySlug(slug);
    if (!market) {
      console.error('[Odds] Failed to get market by slug:', slug);
      return null;
    }

    const conditionId = market.conditionId || market.id;
    const upTokenId = market.upTokenId;
    const downTokenId = market.downTokenId;

    if (!conditionId || !upTokenId || !downTokenId) {
      console.error('[Odds] Missing required data:', {
        conditionId,
        upTokenId,
        downTokenId,
        tokenIds: market.tokenIds
      });
      return null;
    }

    // Step 2: Get live odds from CLOB using actual token IDs (PREFERRED METHOD)
    // Use direct REST API with actual token IDs - more reliable
    
    // Try direct REST API method first (uses actual token IDs)
    let oddsData = await clob.getLiveOddsFromTokenIds(upTokenId, downTokenId);
    
    // Fallback to indices method if direct method fails
    if (!oddsData) {
      const upTokenIndex = market.upTokenIndex;
      const downTokenIndex = market.downTokenIndex;
      
      if (upTokenIndex !== null && downTokenIndex !== null) {
        console.log('[Odds] Falling back to token indices method...');
        oddsData = await clob.getLiveOddsFromTokenIndices(conditionId, upTokenIndex, downTokenIndex);
      }
    }
    
    if (!oddsData) {
      console.error('[Odds] Failed to get live odds from CLOB');
      return null;
    }

      // Step 3: Combine market info with odds data
      return {
        market: {
          slug: slug,
          conditionId: conditionId,
          question: market.question,
          tokenIds: market.tokenIds,
          upTokenId: market.upTokenId,
          downTokenId: market.downTokenId,
          upTokenIndex: market.upTokenIndex,
          downTokenIndex: market.downTokenIndex
        },
        ...oddsData
      };
  } catch (error) {
    console.error('[Odds] Error getting live odds from slug:', error.message);
    return null;
  }
}

/**
 * Get live odds directly from actual token IDs (PREFERRED METHOD)
 * Uses direct REST API with actual ERC1155 token IDs
 * @param {string|number} upTokenId - UP token ID from clobTokenIds
 * @param {string|number} downTokenId - DOWN token ID from clobTokenIds
 * @returns {Promise<object|null>} Object with odds, bestBidAsk, and orderbooks
 */
async function getLiveOddsFromTokenIds(upTokenId, downTokenId) {
  return await clob.getLiveOddsFromTokenIds(upTokenId, downTokenId);
}

/**
 * Get live odds directly from token indices (fallback method)
 * @param {string} conditionId - Market condition ID
 * @param {number} upTokenIndex - UP token index (0 or 1)
 * @param {number} downTokenIndex - DOWN token index (0 or 1)
 * @returns {Promise<object|null>} Object with odds, bestBidAsk, and orderbooks
 */
async function getLiveOddsFromTokenIndices(conditionId, upTokenIndex, downTokenIndex) {
  return await clob.getLiveOddsFromTokenIndices(conditionId, upTokenIndex, downTokenIndex);
}

module.exports = {
  extractMidPrice,
  extractUpProbability,
  extractDownProbability,
  getBestBidAsk,
  getLiveOddsFromSlug,
  getLiveOddsFromTokenIndices,
  getLiveOddsFromTokenIds
};

