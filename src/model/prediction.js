/**
 * MODULE 2: Prediction model
 * Predicts probability that BTC will beat the strike price (UP outcome)
 * Uses strike price and current price to determine required direction
 * Combines multi-timeframe features into probability of beating strike
 */

const { extractFeatures } = require('./features');
const state = require('../data/state');

/**
 * Calculate momentum score from a momentum object
 */
function getMomentumScore(momentum) {
  if (!momentum || momentum.fast === null) return 0;
  
  let score = 0;
  // Fast momentum (most weight for short-term prediction)
  if (momentum.fast > 0) score += 0.12;
  else if (momentum.fast < 0) score -= 0.12;
  
  // Medium momentum
  if (momentum.medium > 0) score += 0.06;
  else if (momentum.medium < 0) score -= 0.06;
  
  // Slow momentum (trend confirmation)
  if (momentum.slow > 0) score += 0.03;
  else if (momentum.slow < 0) score -= 0.03;
  
  return score;
}

/**
 * Calculate probability adjustment based on distance to strike price
 * @param {number} currentPrice - Current BTC price
 * @param {number} strikePrice - Strike/opening price to beat
 * @returns {number} Adjustment factor (-1 to +1)
 */
function calculateStrikePriceAdjustment(currentPrice, strikePrice) {
  if (!currentPrice || !strikePrice) return 0;
  
  const priceDiff = currentPrice - strikePrice;
  const priceDiffPercent = (priceDiff / strikePrice) * 100;
  
  // If already above strike, we have advantage (but need to maintain)
  if (priceDiffPercent > 0.5) {
    // Already 0.5%+ above strike - favorable position
    return Math.min(priceDiffPercent / 10, 0.15); // Max +15% boost
  } else if (priceDiffPercent < -0.5) {
    // Below strike - need upward movement
    // The further below, the harder it is to beat strike
    return Math.max(priceDiffPercent / 10, -0.15); // Max -15% penalty
  }
  
  // Very close to strike (within 0.5%) - neutral
  return 0;
}

/**
 * Calculate support/resistance score
 */
function getSupportResistanceScore(sr) {
  if (!sr || sr.support === null) return 0;
  
  let score = 0;
  if (sr.nearSupport) score += 0.08; // Bounce potential
  if (sr.nearResistance) score -= 0.08; // Rejection potential
  
  // Additional weight based on distance
  if (sr.distanceToSupport < 1.0 && sr.distanceToSupport > 0) {
    score += 0.05 * (1 - sr.distanceToSupport / 1.0); // Closer = stronger signal
  }
  if (sr.distanceToResistance < 1.0 && sr.distanceToResistance > 0) {
    score -= 0.05 * (1 - sr.distanceToResistance / 1.0);
  }
  
  return score;
}

/**
 * Multi-timeframe probability model
 * Predicts probability of beating strike price (UP outcome)
 * @param {number} strikePrice - Strike/opening price to beat (optional)
 * @returns {object} { pUp, pDown } where pUp = probability of beating strike
 */
function predict(strikePrice = null) {
  const features = extractFeatures();
  
  if (!features) {
    return { pUp: 0.5, pDown: 0.5, strikePrice: strikePrice || null };
  }

  // Get current price
  const currentPrice = state.getCurrentPrice();
  
  // If we have strike price, adjust prediction based on distance to strike
  let strikeAdjustment = 0;
  if (strikePrice && currentPrice) {
    strikeAdjustment = calculateStrikePriceAdjustment(currentPrice, strikePrice);
  }

  let score = 0.5; // Start neutral (50/50)

  // === SHORT-TERM SIGNALS (1m) - Highest weight ===
  // Primary momentum (1m timeframe)
  if (features.momentum) {
    const momentumScore = getMomentumScore(features.momentum);
    score += momentumScore * 1.0; // Full weight for short-term
  }

  // Orderbook imbalance (real-time signal)
  if (features.orderbookImbalance > 0.2) score += 0.15; // Strong bid pressure
  if (features.orderbookImbalance < -0.2) score -= 0.15; // Strong ask pressure
  if (features.orderbookImbalance > 0.1) score += 0.06;
  if (features.orderbookImbalance < -0.1) score -= 0.06;

  // Volume imbalance (recent trading activity)
  if (features.volumeImbalance > 0.3) score += 0.12; // Strong buy volume
  if (features.volumeImbalance < -0.3) score -= 0.12; // Strong sell volume
  if (features.volumeImbalance > 0.1) score += 0.04;
  if (features.volumeImbalance < -0.1) score -= 0.04;

  // Short-term support/resistance (1m)
  if (features.supportResistance) {
    const srScore = getSupportResistanceScore(features.supportResistance);
    score += srScore * 0.8; // High weight for short-term S/R
  }

  // Price vs VWAP (1m)
  if (features.priceVsVWAP > 0.5) score += 0.05; // Above VWAP
  if (features.priceVsVWAP < -0.5) score -= 0.05; // Below VWAP

  // === MEDIUM-TERM SIGNALS (15m, 1h) - Confirmation ===
  // 15m momentum (trend confirmation)
  if (features.momentumMultiTimeframe && features.momentumMultiTimeframe['15m']) {
    const momentum15m = getMomentumScore(features.momentumMultiTimeframe['15m']);
    score += momentum15m * 0.4; // Moderate weight
  }

  // 1h momentum (stronger trend)
  if (features.momentumMultiTimeframe && features.momentumMultiTimeframe['1h']) {
    const momentum1h = getMomentumScore(features.momentumMultiTimeframe['1h']);
    score += momentum1h * 0.3; // Lower weight but confirms direction
  }

  // Multi-timeframe support/resistance alignment
  if (features.supportResistanceMultiTimeframe) {
    let alignedBullish = 0;
    let alignedBearish = 0;
    
    // Check alignment across timeframes
    ['1m', '15m', '1h'].forEach(tf => {
      const sr = features.supportResistanceMultiTimeframe[tf];
      if (sr) {
        if (sr.nearSupport) alignedBullish++;
        if (sr.nearResistance) alignedBearish++;
      }
    });
    
    // Bonus for alignment across timeframes
    if (alignedBullish >= 2) score += 0.06;
    if (alignedBearish >= 2) score -= 0.06;
  }

  // Multi-timeframe VWAP alignment
  if (features.priceVsVWAPMultiTimeframe) {
    let aboveVWAP = 0;
    let belowVWAP = 0;
    
    ['1m', '15m', '1h'].forEach(tf => {
      const vwap = features.priceVsVWAPMultiTimeframe[tf];
      if (vwap !== null) {
        if (vwap > 0.3) aboveVWAP++;
        if (vwap < -0.3) belowVWAP++;
      }
    });
    
    if (aboveVWAP >= 2) score += 0.04;
    if (belowVWAP >= 2) score -= 0.04;
  }

  // === LONG-TERM SIGNALS (4h, 1d) - Context ===
  // Long-term momentum for overall trend context
  if (features.momentumMultiTimeframe) {
    if (features.momentumMultiTimeframe['4h']) {
      const momentum4h = getMomentumScore(features.momentumMultiTimeframe['4h']);
      score += momentum4h * 0.15; // Low weight, but provides context
    }
    if (features.momentumMultiTimeframe['1d']) {
      const momentum1d = getMomentumScore(features.momentumMultiTimeframe['1d']);
      score += momentum1d * 0.1; // Very low weight, trend context only
    }
  }

  // === VOLATILITY ADJUSTMENT ===
  // High volatility reduces confidence (use average across timeframes)
  let avgVolatility = features.volatility || 0;
  if (features.volatilityMultiTimeframe) {
    const volatilities = Object.values(features.volatilityMultiTimeframe)
      .filter(v => v !== null && v !== undefined);
    if (volatilities.length > 0) {
      avgVolatility = volatilities.reduce((a, b) => a + b, 0) / volatilities.length;
    }
  }
  
  // Volatility penalty (high volatility = less confident)
  const volatilityPenalty = Math.min(avgVolatility / 2, 0.12);
  score = score * (1 - volatilityPenalty);

  // === CONFLICT DETECTION ===
  // If short-term and long-term signals conflict, reduce confidence
  if (features.momentum && features.momentumMultiTimeframe) {
    const shortTermBullish = features.momentum.fast > 0;
    const longTermBullish = features.momentumMultiTimeframe['4h']?.fast > 0 || 
                           features.momentumMultiTimeframe['1d']?.fast > 0;
    
    if (shortTermBullish !== longTermBullish && longTermBullish !== undefined) {
      score = score * 0.9; // Reduce confidence by 10% on conflict
    }
  }

  // Apply strike price adjustment
  score += strikeAdjustment;
  
  // Clamp between 0.1 and 0.9 (never 100% certain)
  score = Math.max(0.1, Math.min(0.9, score));

  return {
    pUp: score, // Probability of beating strike price (UP outcome)
    pDown: 1 - score, // Probability of NOT beating strike price (DOWN outcome)
    strikePrice: strikePrice || null,
    currentPrice: currentPrice || null,
    strikeAdjustment: strikeAdjustment,
    features, // Include features for debugging
    timestamp: Date.now()
  };
}

module.exports = {
  predict
};

