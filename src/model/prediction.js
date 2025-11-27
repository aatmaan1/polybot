/**
 * MODULE 2: Prediction model
 * Combines multi-timeframe features into p_up and p_down probabilities
 * Uses weighted signals from 1m, 15m, 1h, 4h, and 1d timeframes
 */

const { extractFeatures } = require('./features');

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
 * Returns { p_up, p_down } where p_up + p_down = 1.0
 */
function predict() {
  const features = extractFeatures();
  
  if (!features) {
    return { p_up: 0.5, p_down: 0.5 };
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

  // Clamp between 0.1 and 0.9 (never 100% certain)
  score = Math.max(0.1, Math.min(0.9, score));

  return {
    p_up: score,
    p_down: 1 - score,
    features, // Include features for debugging
    timestamp: Date.now()
  };
}

module.exports = {
  predict
};

