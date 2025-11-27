/**
 * MODULE 2: Edge calculation
 * Compares prediction (p_up) to Polymarket mid price (pm_up)
 * Returns edge and action recommendation
 */

/**
 * Calculate edge between model prediction and market odds
 * @param {number} p_up - Model's probability of price going up
 * @param {number} pm_up - Polymarket's mid-price probability of up
 * @returns {object} Edge calculation result
 */
function calculateEdge(p_up, pm_up) {
  if (pm_up === null || pm_up === undefined) {
    return {
      edge_up: 0,
      edge_down: 0,
      action: 'NO_ACTION',
      reason: 'No Polymarket odds available'
    };
  }

  // Edge = our probability - market probability
  const edge_up = p_up - pm_up;
  const edge_down = (1 - p_up) - (1 - pm_up); // Equivalent to pm_up - p_up

  // Determine action based on edge
  let action = 'NO_ACTION';
  let reason = '';

  if (edge_up > 0.10) {
    action = 'BUY_UP';
    reason = `Edge +${(edge_up * 100).toFixed(1)}% - Model predicts higher probability than market`;
  } else if (edge_down > 0.10) {
    action = 'BUY_DOWN';
    reason = `Edge +${(edge_down * 100).toFixed(1)}% - Model predicts lower probability than market`;
  } else if (Math.abs(edge_up) < 0.02) {
    action = 'NO_ACTION';
    reason = 'Edge too small - market and model agree';
  } else {
    action = 'NO_ACTION';
    reason = `Edge ${(edge_up * 100).toFixed(1)}% - below threshold`;
  }

  return {
    edge_up: parseFloat(edge_up.toFixed(4)),
    edge_down: parseFloat(edge_down.toFixed(4)),
    p_up,
    pm_up,
    action,
    reason,
    timestamp: Date.now()
  };
}

module.exports = {
  calculateEdge
};

