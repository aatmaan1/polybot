/**
 * MODULE 2: Indicator utility functions
 * RSI-like velocity, volatility, VWAP, etc.
 */

const { ema, sma, stdDev, percentChange } = require('../utils/math');

/**
 * Calculate RSI-like velocity indicator
 * Measures momentum strength
 */
function calculateVelocity(prices, period = 14) {
  if (prices.length < period + 1) return null;

  const gains = [];
  const losses = [];

  for (let i = 1; i < prices.length; i++) {
    const change = prices[i] - prices[i - 1];
    if (change > 0) {
      gains.push(change);
      losses.push(0);
    } else {
      gains.push(0);
      losses.push(Math.abs(change));
    }
  }

  const avgGain = sma(gains.slice(-period), period);
  const avgLoss = sma(losses.slice(-period), period);

  if (avgLoss === 0) return 100;
  if (avgGain === 0) return 0;

  const rs = avgGain / avgLoss;
  return 100 - (100 / (1 + rs));
}

/**
 * Calculate volatility (standard deviation of returns)
 */
function calculateVolatility(prices, period = 20) {
  if (prices.length < period + 1) return null;

  const returns = [];
  for (let i = 1; i < prices.length; i++) {
    returns.push(percentChange(prices[i - 1], prices[i]));
  }

  return stdDev(returns.slice(-period));
}

/**
 * Calculate VWAP (Volume Weighted Average Price)
 */
function calculateVWAP(candles) {
  if (candles.length === 0) return null;

  let totalVolumePrice = 0;
  let totalVolume = 0;

  candles.forEach(candle => {
    const typicalPrice = (candle.high + candle.low + candle.close) / 3;
    totalVolumePrice += typicalPrice * candle.volume;
    totalVolume += candle.volume;
  });

  return totalVolume > 0 ? totalVolumePrice / totalVolume : null;
}

/**
 * Calculate momentum (rate of change)
 */
function calculateMomentum(prices, period = 10) {
  if (prices.length < period) return null;
  return percentChange(prices[prices.length - period], prices[prices.length - 1]);
}

/**
 * Calculate fast/medium/slow momentum
 */
function calculateMultiMomentum(prices) {
  return {
    fast: calculateMomentum(prices, 5),
    medium: calculateMomentum(prices, 10),
    slow: calculateMomentum(prices, 20)
  };
}

/**
 * Calculate EMA crossover signal
 */
function calculateEMACrossover(prices, fastPeriod = 12, slowPeriod = 26) {
  if (prices.length < slowPeriod) return null;

  const fastEMA = ema(prices, fastPeriod);
  const slowEMA = ema(prices, slowPeriod);

  if (fastEMA === null || slowEMA === null) return null;

  return {
    fastEMA,
    slowEMA,
    signal: fastEMA > slowEMA ? 'BULLISH' : 'BEARISH',
    crossover: fastEMA - slowEMA
  };
}

module.exports = {
  calculateVelocity,
  calculateVolatility,
  calculateVWAP,
  calculateMomentum,
  calculateMultiMomentum,
  calculateEMACrossover
};

