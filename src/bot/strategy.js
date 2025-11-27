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

  if (edge.action === 'NO_ACTION') {
    return {
      action: 'HOLD',
      reason: edge.reason,
      edge: edge.edge_up
    };
  }

  // Check if edge meets minimum threshold
  const edgeMagnitude = Math.abs(edge.edge_up);
  if (edgeMagnitude < minEdge) {
    return {
      action: 'HOLD',
      reason: `Edge ${(edgeMagnitude * 100).toFixed(1)}% below minimum threshold ${(minEdge * 100).toFixed(1)}%`,
      edge: edge.edge_up
    };
  }

  // Generate signal based on action
  if (edge.action === 'BUY_UP') {
    return {
      action: 'BUY_UP',
      side: 'BUY',
      outcome: 'UP',
      edge: edge.edge_up,
      reason: edge.reason,
      confidence: Math.min(edgeMagnitude * 10, 1.0) // Scale to 0-1
    };
  } else if (edge.action === 'BUY_DOWN') {
    return {
      action: 'BUY_DOWN',
      side: 'BUY',
      outcome: 'DOWN',
      edge: edge.edge_down,
      reason: edge.reason,
      confidence: Math.min(edgeMagnitude * 10, 1.0)
    };
  }

  return {
    action: 'HOLD',
    reason: 'Unknown edge action',
    edge: edge.edge_up
  };
}

/**
 * Process edge and generate signal
 */
function processEdge(prediction, marketOdds) {
  const edge = calculateEdge(prediction.p_up, marketOdds);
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

