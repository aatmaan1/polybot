/**
 * MODULE 2: Fair Value Odds Calculator
 * Calculates what odds SHOULD be based on price position, time remaining, volatility, and orderbook state
 * This is the core of mispricing detection - comparing market odds to fair value odds
 */

const { calculateVolatility } = require('./indicators');
const state = require('../data/state');

/**
 * Estimate expected price movement in remaining time
 * Uses historical volatility and time remaining
 * @param {number} timeRemainingMs - Time remaining in milliseconds
 * @param {number} marketDurationMs - Total market duration
 * @param {number} currentPrice - Current BTC price
 * @returns {object} { expectedMovement, volatilityPercent, reason }
 */
function estimateExpectedPriceMovement(timeRemainingMs, marketDurationMs, currentPrice) {
  if (!timeRemainingMs || !marketDurationMs || !currentPrice) {
    return {
      expectedMovement: null,
      volatilityPercent: 0.5, // Default
      reason: 'Missing price or time data'
    };
  }

  // Get recent price data for volatility calculation
  const candles1m = state.getRecentCandles('1m', 20);
  const prices1m = candles1m.map(c => c.close);
  
  // Calculate volatility (standard deviation of returns)
  let volatilityPercent = 0.5; // Default 0.5% per hour
  if (prices1m.length >= 10) {
    const volatility = calculateVolatility(prices1m, 10);
    if (volatility !== null && volatility > 0) {
      // Convert to percentage and annualize, then scale to timeframe
      volatilityPercent = Math.abs(volatility) * 100;
    }
  }

  // Adjust volatility based on market timeframe
  // Shorter markets (15m) have higher volatility per minute
  const marketHours = marketDurationMs / (1000 * 60 * 60);
  let timeframeVolatilityMultiplier = 1.0;
  
  if (marketHours <= 0.25) {
    // 15m markets: Higher volatility per minute
    timeframeVolatilityMultiplier = 2.0;
  } else if (marketHours <= 1) {
    // 1h markets
    timeframeVolatilityMultiplier = 1.5;
  } else if (marketHours <= 4) {
    // 4h markets
    timeframeVolatilityMultiplier = 1.0;
  } else {
    // Daily+ markets: Lower volatility per hour
    timeframeVolatilityMultiplier = 0.5;
  }

  // Calculate expected movement in remaining time
  const remainingHours = timeRemainingMs / (1000 * 60 * 60);
  const remainingMinutes = timeRemainingMs / (1000 * 60);
  
  // Expected movement = volatility * sqrt(time) (simplified)
  // For short timeframes, use linear approximation
  const expectedMovementPercent = volatilityPercent * timeframeVolatilityMultiplier * Math.sqrt(remainingHours);
  const expectedMovementDollars = currentPrice * (expectedMovementPercent / 100);

  return {
    expectedMovement: expectedMovementDollars,
    expectedMovementPercent,
    volatilityPercent: volatilityPercent * timeframeVolatilityMultiplier,
    remainingHours,
    remainingMinutes,
    reason: `Expected movement: ${expectedMovementPercent.toFixed(2)}% ($${expectedMovementDollars.toFixed(2)}) in ${remainingMinutes.toFixed(1)} minutes`
  };
}

/**
 * Calculate fair value odds based on price position and time remaining
 * Near market end, odds should converge to binary based on whether price can cross strike
 * @param {number} currentPrice - Current BTC price
 * @param {number} strikePrice - Strike/opening price to beat
 * @param {number} timeRemainingMs - Time remaining in milliseconds
 * @param {number} marketDurationMs - Total market duration
 * @param {object} orderbookConsolidation - Orderbook consolidation signal
 * @returns {object} { fairValueUp, fairValueDown, reason, components }
 */
function calculateFairValueOdds(currentPrice, strikePrice, timeRemainingMs, marketDurationMs, orderbookConsolidation = null) {
  if (!currentPrice || !strikePrice) {
    return {
      fairValueUp: 0.5,
      fairValueDown: 0.5,
      reason: 'Missing price data',
      components: {}
    };
  }

  const priceDiff = currentPrice - strikePrice;
  const priceDiffPercent = Math.abs(priceDiff / strikePrice) * 100;
  const priceDiffDollars = Math.abs(priceDiff);
  const isAboveStrike = priceDiff > 0;

  // Estimate expected price movement
  const movementEstimate = estimateExpectedPriceMovement(timeRemainingMs, marketDurationMs, currentPrice);
  const expectedMovement = movementEstimate.expectedMovement || priceDiffDollars * 0.5; // Fallback
  const expectedMovementPercent = movementEstimate.expectedMovementPercent || 0.5;

  // Calculate time remaining as percentage
  const timeRemainingPercent = timeRemainingMs && marketDurationMs
    ? timeRemainingMs / marketDurationMs
    : 1.0;
  const timeRemainingMinutes = timeRemainingMs ? timeRemainingMs / (1000 * 60) : null;

  // Base probability from price position
  // If price is far above strike and can't move down enough → high UP probability
  // If price is far below strike and can't move up enough → high DOWN probability
  
  let baseFairValueUp = 0.5; // Start neutral
  
  if (isAboveStrike) {
    // Price is above strike
    // Can price move down enough to cross strike?
    const requiredDownMovement = priceDiffDollars;
    const canCrossDown = expectedMovement >= requiredDownMovement;
    
    if (!canCrossDown && timeRemainingPercent < 0.2) {
      // Price can't move down enough AND little time left → UP very likely
      // Calculate probability based on how far above strike and time remaining
      const safetyMargin = requiredDownMovement - expectedMovement;
      const safetyMarginPercent = (safetyMargin / strikePrice) * 100;
      
      // More safety margin = higher UP probability
      // Near end = higher certainty
      baseFairValueUp = Math.min(0.98, 0.5 + (safetyMarginPercent * 10) + ((1 - timeRemainingPercent) * 0.3));
    } else if (canCrossDown) {
      // Price CAN move down enough → more uncertain
      // Probability depends on how much movement is needed vs expected
      const movementRatio = requiredDownMovement / Math.max(expectedMovement, 1);
      baseFairValueUp = Math.max(0.1, Math.min(0.9, 0.5 + (0.5 / movementRatio)));
    } else {
      // Price above strike but enough time → moderate UP probability
      baseFairValueUp = 0.5 + Math.min(0.3, priceDiffPercent / 10);
    }
  } else {
    // Price is below strike
    // Can price move up enough to cross strike?
    const requiredUpMovement = Math.abs(priceDiffDollars);
    const canCrossUp = expectedMovement >= requiredUpMovement;
    
    if (!canCrossUp && timeRemainingPercent < 0.2) {
      // Price can't move up enough AND little time left → DOWN very likely
      const safetyMargin = requiredUpMovement - expectedMovement;
      const safetyMarginPercent = (safetyMargin / strikePrice) * 100;
      
      baseFairValueUp = Math.max(0.02, 0.5 - (safetyMarginPercent * 10) - ((1 - timeRemainingPercent) * 0.3));
    } else if (canCrossUp) {
      // Price CAN move up enough → more uncertain
      const movementRatio = requiredUpMovement / Math.max(expectedMovement, 1);
      baseFairValueUp = Math.max(0.1, Math.min(0.9, 0.5 - (0.5 / movementRatio)));
    } else {
      // Price below strike but enough time → moderate DOWN probability
      baseFairValueUp = 0.5 - Math.min(0.3, priceDiffPercent / 10);
    }
  }

  // Time decay adjustment: Near end, odds converge to binary
  let timeDecayAdjustment = 0;
  if (timeRemainingPercent < 0.05) {
    // Less than 5% time (e.g., < 1 min in 15m market)
    // Strong convergence to binary
    if (isAboveStrike && priceDiffPercent > 0.05) {
      timeDecayAdjustment = 0.15; // Boost UP probability
    } else if (!isAboveStrike && priceDiffPercent > 0.05) {
      timeDecayAdjustment = -0.15; // Reduce UP probability (boost DOWN)
    }
  } else if (timeRemainingPercent < 0.15) {
    // Less than 15% time (e.g., < 2 min in 15m market)
    // Moderate convergence
    if (isAboveStrike && priceDiffPercent > 0.1) {
      timeDecayAdjustment = 0.10;
    } else if (!isAboveStrike && priceDiffPercent > 0.1) {
      timeDecayAdjustment = -0.10;
    }
  }

  // Orderbook consolidation adjustment
  let orderbookAdjustment = 0;
  if (orderbookConsolidation && orderbookConsolidation.signal !== 'NEUTRAL') {
    const consolidationStrength = orderbookConsolidation.strength || 0;
    // Only apply if consolidation is strong (> 0.5) and near end
    if (consolidationStrength > 0.5 && timeRemainingPercent < 0.3) {
      if (orderbookConsolidation.signal === 'UP') {
        orderbookAdjustment = consolidationStrength * 0.1; // Boost UP
      } else if (orderbookConsolidation.signal === 'DOWN') {
        orderbookAdjustment = -consolidationStrength * 0.1; // Reduce UP (boost DOWN)
      }
    }
  }

  // Apply adjustments
  let fairValueUp = baseFairValueUp + timeDecayAdjustment + orderbookAdjustment;
  
  // Clamp to reasonable bounds (never 0% or 100% - always some uncertainty)
  fairValueUp = Math.max(0.02, Math.min(0.98, fairValueUp));
  const fairValueDown = 1 - fairValueUp;

  // Build reason string
  const components = {
    baseFairValueUp,
    timeDecayAdjustment,
    orderbookAdjustment,
    priceDiffPercent,
    expectedMovementPercent,
    timeRemainingPercent,
    isAboveStrike
  };

  let reason = `Fair Value: ${(fairValueUp * 100).toFixed(1)}% UP`;
  reason += ` (Price ${isAboveStrike ? '+' : '-'}${priceDiffPercent.toFixed(2)}% from strike`;
  if (timeRemainingMinutes !== null) {
    reason += `, ${timeRemainingMinutes.toFixed(1)} min remaining`;
  }
  reason += `, expected movement: ${expectedMovementPercent.toFixed(2)}%)`;

  return {
    fairValueUp,
    fairValueDown,
    reason,
    components,
    movementEstimate
  };
}

/**
 * Detect if market odds are mispriced relative to fair value
 * @param {number} marketOddsUp - Market odds for UP (0-1)
 * @param {number} fairValueUp - Fair value odds for UP (0-1)
 * @param {number} minMispricingThreshold - Minimum mispricing to consider (default 0.05 = 5%)
 * @returns {object} { isMispriced, mispricingUp, mispricingDown, direction, reason }
 */
function detectMispricing(marketOddsUp, fairValueUp, minMispricingThreshold = 0.05) {
  if (marketOddsUp === null || marketOddsUp === undefined || fairValueUp === null || fairValueUp === undefined) {
    return {
      isMispriced: false,
      mispricingUp: 0,
      mispricingDown: 0,
      direction: null,
      reason: 'Missing odds or fair value data'
    };
  }

  // Mispricing = Fair Value - Market Odds
  // Positive = Market undervalues UP (should buy UP)
  // Negative = Market overvalues UP (should buy DOWN)
  const mispricingUp = fairValueUp - marketOddsUp;
  const mispricingDown = (1 - fairValueUp) - (1 - marketOddsUp); // Equivalent to marketOddsUp - fairValueUp

  const absMispricingUp = Math.abs(mispricingUp);
  const absMispricingDown = Math.abs(mispricingDown);

  // Determine if mispriced and in which direction
  let isMispriced = false;
  let direction = null;
  let reason = '';

  if (mispricingUp > minMispricingThreshold) {
    // Market undervalues UP → Buy UP
    isMispriced = true;
    direction = 'UP';
    reason = `Market undervalues UP: Fair value ${(fairValueUp * 100).toFixed(1)}% vs Market ${(marketOddsUp * 100).toFixed(1)}% (mispricing: +${(mispricingUp * 100).toFixed(1)}%)`;
  } else if (mispricingDown > minMispricingThreshold) {
    // Market undervalues DOWN → Buy DOWN
    isMispriced = true;
    direction = 'DOWN';
    reason = `Market undervalues DOWN: Fair value ${((1 - fairValueUp) * 100).toFixed(1)}% vs Market ${((1 - marketOddsUp) * 100).toFixed(1)}% (mispricing: +${(mispricingDown * 100).toFixed(1)}%)`;
  } else {
    // Not significantly mispriced
    reason = `Market odds align with fair value: Fair value ${(fairValueUp * 100).toFixed(1)}% vs Market ${(marketOddsUp * 100).toFixed(1)}% (mispricing: ${(mispricingUp * 100).toFixed(1)}%)`;
  }

  return {
    isMispriced,
    mispricingUp,
    mispricingDown,
    direction,
    reason,
    fairValueUp,
    marketOddsUp
  };
}

module.exports = {
  calculateFairValueOdds,
  detectMispricing,
  estimateExpectedPriceMovement
};







