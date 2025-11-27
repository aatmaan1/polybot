/**
 * MODULE 4: Trading strategy
 * Converts edges → trading signals
 */

const { getThreshold } = require('../utils/config');
const { calculateEdge } = require('../model/edge');

/**
 * Convert edge to trading signal
 * @param {object} edge - Edge calculation result
 * @returns {object} Trading signal
 */
function generateSignal(edge) {
  const minEdge = getThreshold('minEdge') || 0.05;

  if (edge.action === 'NO_TRADE') {
    return {
      action: 'HOLD',
      reason: edge.reason,
      edge: edge.edgeUp
    };
  }

  // Check if edge meets minimum threshold
  const edgeMagnitude = Math.abs(edge.edgeUp);
  if (edgeMagnitude < minEdge) {
    return {
      action: 'HOLD',
      reason: `Edge ${(edgeMagnitude * 100).toFixed(1)}% below minimum threshold ${(minEdge * 100).toFixed(1)}%`,
      edge: edge.edgeUp
    };
  }

  // Generate signal based on action
  if (edge.action === 'BUY_UP') {
    return {
      action: 'BUY_UP',
      side: 'BUY',
      outcome: 'UP',
      edge: edge.edgeUp,
      reason: edge.reason,
      confidence: Math.min(edgeMagnitude * 10, 1.0) // Scale to 0-1
    };
  } else if (edge.action === 'BUY_DOWN') {
    return {
      action: 'BUY_DOWN',
      side: 'BUY',
      outcome: 'DOWN',
      edge: edge.edgeDown,
      reason: edge.reason,
      confidence: Math.min(edgeMagnitude * 10, 1.0)
    };
  }

  return {
    action: 'HOLD',
    reason: 'Unknown edge action',
    edge: edge.edgeUp
  };
}

/**
 * Process edge and generate signal
 * @param {object} prediction - Prediction object with pUp, strikePrice, currentPrice
 * @param {number} marketOdds - Market odds (pmUp)
 * @param {object} options - Additional context for edge calculation
 */
function processEdge(prediction, marketOdds, options = {}) {
  const edge = calculateEdge(prediction.pUp, marketOdds, {
    marketId: options.marketId,
    currentPrice: prediction.currentPrice || options.currentPrice,
    strikePrice: prediction.strikePrice || options.strikePrice,
    timeRemainingMs: options.timeRemainingMs,
    marketDurationMs: options.marketDurationMs,
    orderbookUp: options.orderbookUp,
    orderbookDown: options.orderbookDown
  });
  const signal = generateSignal(edge);

  return {
    ...signal,
    prediction,
    edge,
    marketOdds,
    timestamp: Date.now()
  };
}

module.exports = {
  generateSignal,
  processEdge
};

