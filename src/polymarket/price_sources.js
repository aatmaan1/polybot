/**
 * Price Sources - Direct API access for Price to Beat
 * Backup methods when web scraping fails or is slow
 */

const axios = require('axios');

/**
 * Get Chainlink BTC/USD price at a specific timestamp
 * Note: Chainlink doesn't have a direct REST API for historical prices
 * We use Binance as a proxy since Chainlink and Binance prices are typically very close
 * (usually within $1-5 difference)
 */
async function getChainlinkPrice(timestamp) {
  try {
    // Chainlink prices are typically very close to Binance prices
    // We'll use Binance as a proxy
    const binancePrice = await getBinancePriceAtTime(timestamp, '15m');
    if (binancePrice) {
      return {
        ...binancePrice,
        source: 'Binance (proxy for Chainlink)',
        note: 'Chainlink prices are typically within $1-5 of Binance'
      };
    }
    return null;
  } catch (error) {
    console.error('[PriceSources] Error fetching Chainlink price:', error.message);
    return null;
  }
}

/**
 * Get Binance BTC/USDT price at a specific timestamp
 * Uses Binance candle data
 */
async function getBinancePriceAtTime(timestamp, interval = '15m') {
  try {
    // timestamp is in seconds, convert to milliseconds for Date
    const targetTime = new Date(timestamp * 1000);
    const targetUnix = Math.floor(targetTime.getTime()); // milliseconds
    
    // Map interval to Binance format
    const binanceInterval = interval === '15m' ? '15m' : 
                            interval === '1h' ? '1h' :
                            interval === '4h' ? '4h' :
                            interval === '1d' ? '1d' : '15m';
    
    const intervalMs = getIntervalMs(binanceInterval);
    
    // Get candles from Binance
    // For historical data, we need to get candles around the target time
    const response = await axios.get('https://api.binance.com/api/v3/klines', {
      params: {
        symbol: 'BTCUSDT',
        interval: binanceInterval,
        limit: 500
      },
      timeout: 10000
    });
    
    if (!response.data || response.data.length === 0) {
      console.warn('[PriceSources] No candles returned from Binance');
      return null;
    }
    
    // Find the candle that matches the timestamp
    // Binance candles: [openTime (ms), open, high, low, close, volume, ...]
    for (const candle of response.data) {
      const candleOpenTime = parseInt(candle[0]); // milliseconds
      const candleCloseTime = candleOpenTime + intervalMs;
      
      // Check if timestamp falls within this candle's time range
      if (targetUnix >= candleOpenTime && targetUnix < candleCloseTime) {
        return {
          price: parseFloat(candle[1]), // Open price
          openTime: new Date(candleOpenTime),
          closePrice: parseFloat(candle[4]),
          high: parseFloat(candle[2]),
          low: parseFloat(candle[3]),
          volume: parseFloat(candle[5]),
          source: 'Binance'
        };
      }
    }
    
    // If no exact match, find closest candle
    let closestCandle = null;
    let minDiff = Infinity;
    
    for (const candle of response.data) {
      const candleOpenTime = parseInt(candle[0]);
      const diff = Math.abs(candleOpenTime - targetUnix);
      
      if (diff < minDiff) {
        minDiff = diff;
        closestCandle = candle;
      }
    }
    
    // Accept if within the interval duration
    if (closestCandle && minDiff < intervalMs) {
      return {
        price: parseFloat(closestCandle[1]),
        openTime: new Date(parseInt(closestCandle[0])),
        closePrice: parseFloat(closestCandle[4]),
        high: parseFloat(closestCandle[2]),
        low: parseFloat(closestCandle[3]),
        volume: parseFloat(closestCandle[5]),
        source: 'Binance',
        note: `Using closest candle (${Math.floor(minDiff / 1000)}s difference)`
      };
    }
    
    console.warn(`[PriceSources] No matching candle found for timestamp ${timestamp} (${targetTime.toISOString()})`);
    return null;
  } catch (error) {
    console.error('[PriceSources] Error fetching Binance price:', error.message);
    return null;
  }
}

/**
 * Get interval duration in milliseconds
 */
function getIntervalMs(interval) {
  const intervals = {
    '1m': 60 * 1000,
    '5m': 5 * 60 * 1000,
    '15m': 15 * 60 * 1000,
    '1h': 60 * 60 * 1000,
    '4h': 4 * 60 * 60 * 1000,
    '1d': 24 * 60 * 60 * 1000
  };
  return intervals[interval] || 15 * 60 * 1000;
}

/**
 * Determine price source based on market type and resolution source
 */
function determinePriceSource(market) {
  const resolutionSource = market.resolutionSource || market.resolution_source || '';
  const slug = (market.slug || '').toLowerCase();
  const question = (market.question || market.title || '').toLowerCase();
  
  // Check resolution source field
  if (resolutionSource.includes('chain.link') || resolutionSource.includes('chainlink')) {
    return 'chainlink';
  }
  
  // Check market type by slug/pattern
  if (slug.includes('btc-updown-15m-') || slug.includes('15m')) {
    return 'chainlink'; // 15m markets use Chainlink
  }
  
  if (slug.includes('bitcoin-up-or-down-on-') && !slug.includes('am-et') && !slug.includes('pm-et')) {
    return 'binance'; // Daily markets use Binance
  }
  
  if (slug.includes('btc-updown-4h-') || slug.includes('4h')) {
    return 'chainlink'; // 4h markets likely use Chainlink
  }
  
  if (slug.includes('bitcoin-up-or-down-') && (slug.includes('am-et') || slug.includes('pm-et'))) {
    return 'chainlink'; // Hourly markets likely use Chainlink
  }
  
  // Default to Chainlink for BTC markets
  return 'chainlink';
}

/**
 * Get price to beat from the appropriate source
 * Tries web scraping first, then falls back to direct API
 */
async function getPriceToBeat(market, webScrapedPrice = null) {
  // If web scraping succeeded, use that
  if (webScrapedPrice !== null && webScrapedPrice !== undefined) {
    return {
      price: webScrapedPrice,
      source: 'Chainlink (scraped from Polymarket)',
      method: 'web_scraping'
    };
  }
  
  // Determine which source to use
  const priceSource = determinePriceSource(market);
  
  // Extract timestamp from slug or use startDate
  let timestamp = null;
  if (market.slug) {
    // Try 15m pattern
    if (market.slug.includes('btc-updown-15m-')) {
      const timestampStr = market.slug.split('btc-updown-15m-')[1];
      if (timestampStr) {
        timestamp = parseInt(timestampStr);
      }
    }
    // Try 4h pattern
    else if (market.slug.includes('btc-updown-4h-')) {
      const timestampStr = market.slug.split('btc-updown-4h-')[1];
      if (timestampStr) {
        timestamp = parseInt(timestampStr);
      }
    }
  }
  
  if (!timestamp && market.startDate) {
    timestamp = Math.floor(new Date(market.startDate).getTime() / 1000);
  }
  
  if (!timestamp) {
    console.warn('[PriceSources] Could not determine timestamp for market:', market.slug);
    return null;
  }
  
  // Get price from appropriate source
  if (priceSource === 'chainlink') {
    // For Chainlink, we'll use Binance as proxy since Chainlink API is not directly accessible
    // The prices are usually very close
    console.log('[PriceSources] Using Binance as proxy for Chainlink (prices are very close)');
    const binancePrice = await getBinancePriceAtTime(timestamp, '15m');
    if (binancePrice) {
      return {
        price: binancePrice.price,
        source: 'Binance (proxy for Chainlink)',
        method: 'api_backup',
        note: 'Chainlink prices are typically within $1-5 of Binance'
      };
    }
  } else if (priceSource === 'binance') {
    // Determine interval from market period
    const period = market.period || '15m';
    const binancePrice = await getBinancePriceAtTime(timestamp, period);
    if (binancePrice) {
      return {
        price: binancePrice.price,
        source: 'Binance',
        method: 'api_backup'
      };
    }
  }
  
  return null;
}

module.exports = {
  getChainlinkPrice,
  getBinancePriceAtTime,
  determinePriceSource,
  getPriceToBeat
};

