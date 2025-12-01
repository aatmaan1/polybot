/**
 * MODULE 4: Trading Rules Configuration
 * Defines all trading limits, thresholds, and constraints
 */

const { getConfig } = require('../utils/config');

/**
 * Get trading configuration
 */
function getTradingConfig() {
  const config = getConfig();
  return config.trading || {};
}

/**
 * Rule #1: Bet Size
 * Fixed bet size per trade in USD
 * @returns {number} Bet size in USD
 */
function getBetSize() {
  const trading = getTradingConfig();
  return trading.betSize || 5; // Default: $5
}

/**
 * Rule #2: Maximum Positions Per Market
 * Maximum number of BUY_UP or BUY_DOWN positions allowed per market
 * @returns {number} Maximum positions per market
 */
function getMaxPositionsPerMarket() {
  const trading = getTradingConfig();
  return trading.maxPositionsPerMarket || 3; // Default: 3
}

/**
 * Rule #3: Stop Loss Threshold
 * Minimum percentage of initial bet value before considering stop loss
 * Example: 0.25 = 25% of initial bet
 * @returns {number} Stop loss threshold (0-1)
 */
function getStopLossThreshold() {
  const trading = getTradingConfig();
  return trading.stopLossThreshold || 0.25; // Default: 25%
}

/**
 * Rule #4: Take Profit Threshold
 * Minimum percentage of initial bet value before considering taking profit
 * Example: 0.25 = 25% of initial bet
 * @returns {number} Take profit threshold (0-1)
 */
function getTakeProfitThreshold() {
  const trading = getTradingConfig();
  return trading.takeProfitThreshold || 0.25; // Default: 25%
}

/**
 * Check if position has reached stop loss threshold
 * @param {number} initialBetValue - Initial bet value in USD
 * @param {number} currentValue - Current position value in USD
 * @returns {boolean} True if stop loss threshold reached
 */
function hasReachedStopLoss(initialBetValue, currentValue) {
  const threshold = getStopLossThreshold();
  const loss = initialBetValue - currentValue;
  const lossPercent = loss / initialBetValue;
  
  return lossPercent >= threshold;
}

/**
 * Check if position has reached take profit threshold
 * 
 * NOTE: Take profit is DISABLED by design.
 * Profitable positions should be held until market end and redeemed.
 * This provides maximum profit (100% of position value if correct)
 * vs selling early at market price.
 * 
 * @param {number} initialBetValue - Initial bet value in USD
 * @param {number} currentValue - Current position value in USD
 * @returns {boolean} Always returns false - hold for redemption
 */
function hasReachedTakeProfit(initialBetValue, currentValue) {
  // DISABLED: Don't auto-exit profitable positions
  // Instead, hold until market end and redeem for full value
  // 
  // Original logic (for reference):
  // const threshold = getTakeProfitThreshold();
  // const profit = currentValue - initialBetValue;
  // const profitPercent = profit / initialBetValue;
  // return profitPercent >= threshold;
  
  return false; // Always hold profitable positions
}

/**
 * Calculate stop loss price based on initial bet and entry price
 * @param {number} entryPrice - Entry price (0-1 probability)
 * @param {number} initialBetValue - Initial bet value in USD
 * @param {string} direction - 'UP' or 'DOWN'
 * @returns {number|null} Stop loss price (0-1) or null if invalid
 */
function calculateStopLossPrice(entryPrice, initialBetValue, direction) {
  const threshold = getStopLossThreshold();
  
  if (direction === 'UP') {
    // For UP position: stop loss if price drops below entry - threshold
    // But we need to account for the fact that price can't go below 0
    const stopLossPrice = Math.max(0, entryPrice - threshold);
    return stopLossPrice;
  } else if (direction === 'DOWN') {
    // For DOWN position: stop loss if price rises above entry + threshold
    // But we need to account for the fact that price can't go above 1
    const stopLossPrice = Math.min(1, entryPrice + threshold);
    return stopLossPrice;
  }
  
  return null;
}

/**
 * Calculate take profit price based on initial bet and entry price
 * @param {number} entryPrice - Entry price (0-1 probability)
 * @param {number} initialBetValue - Initial bet value in USD
 * @param {string} direction - 'UP' or 'DOWN'
 * @returns {number|null} Take profit price (0-1) or null if invalid
 */
function calculateTakeProfitPrice(entryPrice, initialBetValue, direction) {
  const threshold = getTakeProfitThreshold();
  
  if (direction === 'UP') {
    // For UP position: take profit if price rises above entry + threshold
    const takeProfitPrice = Math.min(1, entryPrice + threshold);
    return takeProfitPrice;
  } else if (direction === 'DOWN') {
    // For DOWN position: take profit if price drops below entry - threshold
    const takeProfitPrice = Math.max(0, entryPrice - threshold);
    return takeProfitPrice;
  }
  
  return null;
}

/**
 * Get all trading rules as an object
 * @returns {object} All trading rules
 */
function getAllTradingRules() {
  return {
    betSize: getBetSize(),
    maxPositionsPerMarket: getMaxPositionsPerMarket(),
    stopLossThreshold: getStopLossThreshold(),
    takeProfitThreshold: getTakeProfitThreshold()
  };
}

module.exports = {
  // Rule getters
  getBetSize,
  getMaxPositionsPerMarket,
  getStopLossThreshold,
  getTakeProfitThreshold,
  
  // Convenience functions
  getAllTradingRules,
  
  // Position management helpers
  hasReachedStopLoss,
  hasReachedTakeProfit,
  calculateStopLossPrice,
  calculateTakeProfitPrice
};

