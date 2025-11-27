/**
 * MODULE 2: Feature extraction
 * Computes raw features: momentum, orderbook imbalance, volume imbalance, S/R, volatility
 */

const state = require('../data/state');
const { calculateMultiMomentum, calculateVolatility, calculateVWAP } = require('./indicators');

/**
 * Extract all features from current state
 * Uses multiple timeframes for comprehensive analysis
 */
function extractFeatures() {
  const trades = state.getRecentTrades(100);
  const candles1m = state.getRecentCandles('1m', 50);
  const candles15m = state.getRecentCandles('15m', 50);
  const candles1h = state.getRecentCandles('1h', 50);
  const candles4h = state.getRecentCandles('4h', 50);
  const candles1d = state.getRecentCandles('1d', 50);
  const candles1w = state.getRecentCandles('1w', 50);
  const candles1M = state.getRecentCandles('1M', 50);
  const orderbook = state.getOrderbook();
  const currentPrice = state.getCurrentPrice();

  if (!currentPrice || candles1m.length === 0) {
    return null;
  }

  // 1. Momentum (fast/medium/slow) - using 1m for short-term
  const prices1m = candles1m.map(c => c.close);
  const momentum = calculateMultiMomentum(prices1m);

  // Multi-timeframe momentum
  const momentum15m = candles15m.length > 0 ? calculateMultiMomentum(candles15m.map(c => c.close)) : null;
  const momentum1h = candles1h.length > 0 ? calculateMultiMomentum(candles1h.map(c => c.close)) : null;
  const momentum4h = candles4h.length > 0 ? calculateMultiMomentum(candles4h.map(c => c.close)) : null;
  const momentum1d = candles1d.length > 0 ? calculateMultiMomentum(candles1d.map(c => c.close)) : null;
  const momentum1w = candles1w.length > 0 ? calculateMultiMomentum(candles1w.map(c => c.close)) : null;
  const momentum1M = candles1M.length > 0 ? calculateMultiMomentum(candles1M.map(c => c.close)) : null;

  // 2. Orderbook imbalance
  const obImbalance = calculateOrderbookImbalance(orderbook, currentPrice);

  // 3. Volume imbalance
  const volumeImbalance = calculateVolumeImbalance(trades);

  // 4. Support/Resistance levels - use multiple timeframes
  const supportResistance1m = calculateSupportResistance(candles1m);
  const supportResistance15m = candles15m.length > 0 ? calculateSupportResistance(candles15m) : null;
  const supportResistance1h = candles1h.length > 0 ? calculateSupportResistance(candles1h) : null;
  const supportResistance4h = candles4h.length > 0 ? calculateSupportResistance(candles4h) : null;
  const supportResistance1d = candles1d.length > 0 ? calculateSupportResistance(candles1d) : null;
  const supportResistance1w = candles1w.length > 0 ? calculateSupportResistance(candles1w) : null;
  const supportResistance1M = candles1M.length > 0 ? calculateSupportResistance(candles1M) : null;

  // 5. Volatility - multiple timeframes
  const volatility1m = calculateVolatility(prices1m, 20);
  const volatility15m = candles15m.length > 0 ? calculateVolatility(candles15m.map(c => c.close), 20) : null;
  const volatility1h = candles1h.length > 0 ? calculateVolatility(candles1h.map(c => c.close), 20) : null;

  // 6. VWAP - multiple timeframes
  const vwap1m = calculateVWAP(candles1m);
  const vwap15m = candles15m.length > 0 ? calculateVWAP(candles15m) : null;
  const vwap1h = candles1h.length > 0 ? calculateVWAP(candles1h) : null;

  // 7. Price position relative to VWAP
  const priceVsVWAP1m = vwap1m ? ((currentPrice - vwap1m) / vwap1m) * 100 : 0;
  const priceVsVWAP15m = vwap15m ? ((currentPrice - vwap15m) / vwap15m) * 100 : null;
  const priceVsVWAP1h = vwap1h ? ((currentPrice - vwap1h) / vwap1h) * 100 : null;

  return {
    // Short-term features (1m)
    momentum,
    volatility: volatility1m || 0,
    vwap: vwap1m || currentPrice,
    priceVsVWAP: priceVsVWAP1m,
    supportResistance: supportResistance1m,
    
    // Multi-timeframe features
    momentumMultiTimeframe: {
      '1m': momentum,
      '15m': momentum15m,
      '1h': momentum1h,
      '4h': momentum4h,
      '1d': momentum1d,
      '1w': momentum1w,
      '1M': momentum1M
    },
    volatilityMultiTimeframe: {
      '1m': volatility1m,
      '15m': volatility15m,
      '1h': volatility1h
    },
    vwapMultiTimeframe: {
      '1m': vwap1m,
      '15m': vwap15m,
      '1h': vwap1h
    },
    priceVsVWAPMultiTimeframe: {
      '1m': priceVsVWAP1m,
      '15m': priceVsVWAP15m,
      '1h': priceVsVWAP1h
    },
    supportResistanceMultiTimeframe: {
      '1m': supportResistance1m,
      '15m': supportResistance15m,
      '1h': supportResistance1h,
      '4h': supportResistance4h,
      '1d': supportResistance1d,
      '1w': supportResistance1w,
      '1M': supportResistance1M
    },
    
    // Common features
    orderbookImbalance: obImbalance,
    volumeImbalance,
    currentPrice,
    timestamp: Date.now()
  };
}

/**
 * Calculate orderbook imbalance
 * Positive = more bids (bullish), Negative = more asks (bearish)
 */
function calculateOrderbookImbalance(orderbook, currentPrice) {
  if (!orderbook || !orderbook.bids || !orderbook.asks) return 0;

  const bids = orderbook.bids.slice(0, 10); // Top 10 bids
  const asks = orderbook.asks.slice(0, 10); // Top 10 asks

  const totalBidVolume = bids.reduce((sum, [price, qty]) => sum + qty, 0);
  const totalAskVolume = asks.reduce((sum, [price, qty]) => sum + qty, 0);

  if (totalBidVolume + totalAskVolume === 0) return 0;

  // Imbalance ratio: -1 to +1
  return (totalBidVolume - totalAskVolume) / (totalBidVolume + totalAskVolume);
}

/**
 * Calculate volume imbalance from recent trades
 * Positive = more buy volume, Negative = more sell volume
 */
function calculateVolumeImbalance(trades) {
  if (trades.length === 0) return 0;

  let buyVolume = 0;
  let sellVolume = 0;

  trades.forEach(trade => {
    if (!trade.isBuyerMaker) {
      buyVolume += trade.quantity;
    } else {
      sellVolume += trade.quantity;
    }
  });

  const totalVolume = buyVolume + sellVolume;
  if (totalVolume === 0) return 0;

  return (buyVolume - sellVolume) / totalVolume;
}

/**
 * Calculate support and resistance levels
 * Uses recent highs and lows
 */
function calculateSupportResistance(candles, lookback = 20) {
  if (candles.length < lookback) return { support: null, resistance: null };

  const recent = candles.slice(-lookback);
  const highs = recent.map(c => c.high);
  const lows = recent.map(c => c.low);

  const resistance = Math.max(...highs);
  const support = Math.min(...lows);
  const currentPrice = candles[candles.length - 1].close;

  // Distance to support/resistance as percentage
  const distanceToResistance = ((resistance - currentPrice) / currentPrice) * 100;
  const distanceToSupport = ((currentPrice - support) / currentPrice) * 100;

  return {
    support,
    resistance,
    currentPrice,
    distanceToResistance,
    distanceToSupport,
    nearSupport: distanceToSupport < 0.5, // Within 0.5%
    nearResistance: distanceToResistance < 0.5
  };
}

module.exports = {
  extractFeatures,
  calculateOrderbookImbalance,
  calculateVolumeImbalance,
  calculateSupportResistance
};

