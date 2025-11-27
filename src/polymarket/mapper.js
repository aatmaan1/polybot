/**
 * MODULE 3: Polymarket data mapper
 * Converts Polymarket format → clean unified structure
 */

/**
 * Map Polymarket market to unified format
 */
function mapMarket(market) {
  return {
    id: market.condition_id || market.id,
    question: market.question || market.title,
    slug: market.slug,
    endDate: market.end_date_iso,
    liquidity: market.liquidity || 0,
    volume: market.volume || 0,
    active: market.active !== false,
    outcomes: market.outcomes || []
  };
}

/**
 * Map Polymarket orderbook to unified format
 * Handles both CLOB client format and API format
 */
function mapOrderbook(orderbookData) {
  if (!orderbookData) {
    return null;
  }

  // CLOB client may return bids/asks as arrays of objects or arrays of [price, size]
  let bids = [];
  let asks = [];

  // Handle bids
  if (orderbookData.bids && Array.isArray(orderbookData.bids)) {
    bids = orderbookData.bids.map(order => {
      // Handle array format [price, size]
      if (Array.isArray(order)) {
        return {
          price: parseFloat(order[0]),
          size: parseFloat(order[1]),
          side: 'bid'
        };
      }
      // Handle object format {price, size} or {price: ..., size: ...}
      return {
        price: parseFloat(order.price || order[0] || 0),
        size: parseFloat(order.size || order.qty || order.quantity || order[1] || 0),
        side: 'bid'
      };
    }).filter(order => order.price > 0 && order.size > 0);
  }

  // Handle asks
  if (orderbookData.asks && Array.isArray(orderbookData.asks)) {
    asks = orderbookData.asks.map(order => {
      // Handle array format [price, size]
      if (Array.isArray(order)) {
        return {
          price: parseFloat(order[0]),
          size: parseFloat(order[1]),
          side: 'ask'
        };
      }
      // Handle object format {price, size} or {price: ..., size: ...}
      return {
        price: parseFloat(order.price || order[0] || 0),
        size: parseFloat(order.size || order.qty || order.quantity || order[1] || 0),
        side: 'ask'
      };
    }).filter(order => order.price > 0 && order.size > 0);
  }

  // Sort bids descending (highest first) and asks ascending (lowest first)
  bids.sort((a, b) => b.price - a.price);
  asks.sort((a, b) => a.price - b.price);

  if (bids.length === 0 && asks.length === 0) {
    return null;
  }

  return {
    bids,
    asks,
    timestamp: Date.now()
  };
}

/**
 * Map Polymarket outcome to unified format
 */
function mapOutcome(outcome) {
  return {
    id: outcome.outcome_id || outcome.id,
    title: outcome.title || outcome.name,
    price: parseFloat(outcome.price || 0),
    side: outcome.side || outcome.outcome
  };
}

/**
 * Map full market with orderbook
 */
function mapMarketWithOrderbook(marketData, orderbookData) {
  const market = mapMarket(marketData);
  const orderbook = mapOrderbook(orderbookData);
  
  return {
    ...market,
    orderbook
  };
}

module.exports = {
  mapMarket,
  mapOrderbook,
  mapOutcome,
  mapMarketWithOrderbook
};

