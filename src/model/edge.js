/**
 * MODULE 2: Edge calculation
 * Compares prediction (p_up) to Polymarket mid price (pm_up)
 * Returns edge and action recommendation
 */

/**
 * Calculate edge between model prediction and market odds
 * @param {number} pUp - Model's probability of price going up
 * @param {number} pmUp - Polymarket's mid-price probability of up
 * @returns {object} Edge calculation result
 */
function calculateEdge(pUp, pmUp) {
  if (pmUp === null || pmUp === undefined) {
    return {
      edgeUp: 0,
      edgeDown: 0,
      action: 'NO_TRADE',
      reason: 'No Polymarket odds available'
    };
  }

  // Edge = our probability - market probability
  const edgeUp = pUp - pmUp;
  const edgeDown = (1 - pUp) - (1 - pmUp); // Equivalent to pmUp - pUp

  // Determine action based on edge
  let action = 'NO_TRADE';
  let reason = '';

  if (edgeUp > 0.10) {
    action = 'BUY_UP';
    reason = `Edge +${(edgeUp * 100).toFixed(1)}% - Model predicts higher probability than market`;
  } else if (edgeDown > 0.10) {
    action = 'BUY_DOWN';
    reason = `Edge +${(edgeDown * 100).toFixed(1)}% - Model predicts lower probability than market`;
  } else if (Math.abs(edgeUp) < 0.02) {
    action = 'NO_TRADE';
    reason = 'Edge too small - market and model agree';
  } else {
    action = 'NO_TRADE';
    reason = `Edge ${(edgeUp * 100).toFixed(1)}% - below threshold`;
  }

  return {
    edgeUp: parseFloat(edgeUp.toFixed(4)),
    edgeDown: parseFloat(edgeDown.toFixed(4)),
    pUp,
    pmUp,
    action,
    reason,
    timestamp: Date.now()
  };
}

module.exports = {
  calculateEdge
};

