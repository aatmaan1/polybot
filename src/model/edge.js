/**
 * MODULE 2: Edge calculation
 * Compares prediction (p_up) to Polymarket mid price (pm_up)
 * Returns edge and action recommendation with stability, orderbook depth, and time decay considerations
 */

const { getMaxPositionsPerMarket } = require('../bot/trading_rules');
const positionTracker = require('../bot/position_tracker');
const signalTracker = require('./signal_tracker');
const orderbookTracker = require('./orderbook_tracker');
const recommendationTracker = require('./recommendation_tracker');
const { calculateFairValueOdds, detectMispricing } = require('./fair_value');
const state = require('../data/state');

// Store recent edge calculations for stability (require confirmation)
const edgeHistory = [];
const HISTORY_SIZE = 3; // Require 3 consecutive confirmations
const MIN_EDGE_THRESHOLD = 0.08; // Minimum edge to consider (8%)

/**
 * Calculate orderbook depth score
 * Higher depth = more liquidity = better for trading
 * @param {object} orderbook - Orderbook data (can be array format or object format)
 * @returns {number} Depth score (0-1)
 */
function calculateOrderbookDepth(orderbook) {
  if (!orderbook || !orderbook.bids || !orderbook.asks) {
    return 0; // No orderbook = no depth
  }

  // Calculate total liquidity in top 5 levels
  const topBids = orderbook.bids.slice(0, 5);
  const topAsks = orderbook.asks.slice(0, 5);

  let totalDepth = 0;
  
  // Handle both array format [price, size] and object format {price, size}
  topBids.forEach((bid) => {
    let price, size;
    if (Array.isArray(bid)) {
      [price, size] = bid;
    } else if (typeof bid === 'object') {
      price = bid.price || bid[0];
      size = bid.size || bid.qty || bid.quantity || bid[1];
    } else {
      return; // Skip invalid format
    }
    totalDepth += parseFloat(price) * parseFloat(size);
  });
  
  topAsks.forEach((ask) => {
    let price, size;
    if (Array.isArray(ask)) {
      [price, size] = ask;
    } else if (typeof ask === 'object') {
      price = ask.price || ask[0];
      size = ask.size || ask.qty || ask.quantity || ask[1];
    } else {
      return; // Skip invalid format
    }
    totalDepth += parseFloat(price) * parseFloat(size);
  });

  // Normalize: $100+ = good depth (score 1.0), $10 = minimum (score 0.1)
  const normalizedDepth = Math.min(1.0, Math.max(0.1, totalDepth / 100));
  
  return normalizedDepth;
}

/**
 * Calculate time decay factor
 * As market approaches end, odds become more certain (less edge opportunity)
 * @param {number} timeRemainingMs - Time remaining in milliseconds
 * @param {number} marketDurationMs - Total market duration in milliseconds
 * @returns {number} Time decay factor (0-1), lower = less time = less opportunity
 */
function calculateTimeDecay(timeRemainingMs, marketDurationMs) {
  if (!timeRemainingMs || !marketDurationMs || timeRemainingMs <= 0) {
    return 0; // Market expired or invalid
  }

  const timeRemainingPercent = timeRemainingMs / marketDurationMs;
  
  // More time remaining = more opportunity (higher factor)
  // Less than 10% time remaining = very low factor (odds stabilizing)
  if (timeRemainingPercent < 0.1) {
    return 0.3; // Very low opportunity near end
  } else if (timeRemainingPercent < 0.25) {
    return 0.5; // Moderate opportunity
  } else {
    return 1.0; // Full opportunity
  }
}

/**
 * Calculate market certainty score
 * Combines orderbook certainty, time remaining, and price distance from strike
 * This is the MOST CRITICAL factor for near-end trading decisions
 * @param {object} orderbookUp - UP token orderbook
 * @param {object} orderbookDown - DOWN token orderbook
 * @param {number} timeRemainingMs - Time remaining in milliseconds
 * @param {number} marketDurationMs - Total market duration in milliseconds
 * @param {number} currentPrice - Current BTC price
 * @param {number} strikePrice - Strike/opening price
 * @returns {object} Market certainty analysis
 */
function calculateMarketCertainty(orderbookUp, orderbookDown, timeRemainingMs, marketDurationMs, currentPrice, strikePrice) {
  // 1. Orderbook certainty (50% weight)
  const orderbookCertainty = orderbookTracker.calculateOrderbookCertainty(orderbookUp, orderbookDown);
  const obCertaintyScore = orderbookCertainty.certainty;
  const winningDirection = orderbookCertainty.winningDirection;

  // 2. Time certainty (30% weight)
  // As time runs out, market becomes more certain
  let timeCertaintyScore = 0;
  let timeReason = '';
  if (timeRemainingMs && marketDurationMs) {
    const timeRemainingPercent = timeRemainingMs / marketDurationMs;
    const timeRemainingMinutes = timeRemainingMs / (1000 * 60);
    
    // Exponential decay: certainty increases as time runs out
    if (timeRemainingMinutes < 2) {
      timeCertaintyScore = 0.95; // Very high certainty with < 2 min
      timeReason = `Less than 2 minutes remaining (${timeRemainingMinutes.toFixed(1)} min)`;
    } else if (timeRemainingMinutes < 5) {
      timeCertaintyScore = 0.85; // High certainty with < 5 min
      timeReason = `Less than 5 minutes remaining (${timeRemainingMinutes.toFixed(1)} min)`;
    } else if (timeRemainingMinutes < 10) {
      timeCertaintyScore = 0.7; // Moderate certainty with < 10 min
      timeReason = `Less than 10 minutes remaining (${timeRemainingMinutes.toFixed(1)} min)`;
    } else {
      timeCertaintyScore = 0.3; // Low certainty with > 10 min
      timeReason = `${timeRemainingMinutes.toFixed(1)} minutes remaining`;
    }
    
    // Exponential weighting: certainty increases faster near end
    timeCertaintyScore = Math.min(1, timeCertaintyScore * Math.pow(1 - timeRemainingPercent, 0.5));
  }

  // 3. Price distance certainty (20% weight)
  // If price is far from strike near end, harder to reverse
  let priceCertaintyScore = 0;
  let priceReason = '';
  if (currentPrice && strikePrice) {
    const priceDiff = currentPrice - strikePrice;
    const priceDiffPercent = Math.abs(priceDiff / strikePrice) * 100;
    
    // If price is far from strike AND time is short, high certainty
    if (timeRemainingMs && marketDurationMs) {
      const timeRemainingPercent = timeRemainingMs / marketDurationMs;
      
      if (priceDiffPercent > 1.0 && timeRemainingPercent < 0.1) {
        // Price > 1% away from strike with < 10% time = very certain
        priceCertaintyScore = 0.9;
        priceReason = `Price ${priceDiffPercent.toFixed(2)}% ${priceDiff > 0 ? 'above' : 'below'} strike with < 10% time remaining`;
      } else if (priceDiffPercent > 0.5 && timeRemainingPercent < 0.2) {
        // Price > 0.5% away with < 20% time = high certainty
        priceCertaintyScore = 0.75;
        priceReason = `Price ${priceDiffPercent.toFixed(2)}% ${priceDiff > 0 ? 'above' : 'below'} strike with < 20% time remaining`;
      } else {
        priceCertaintyScore = 0.3; // Low certainty otherwise
        priceReason = `Price ${priceDiffPercent.toFixed(2)}% ${priceDiff > 0 ? 'above' : 'below'} strike`;
      }
    } else {
      priceCertaintyScore = 0.2; // Low certainty if time unknown
      priceReason = `Price ${priceDiffPercent.toFixed(2)}% ${priceDiff > 0 ? 'above' : 'below'} strike (time unknown)`;
    }
  }

  // Combined certainty (weighted average)
  const certainty = (
    obCertaintyScore * 0.5 +      // 50% weight on orderbook
    timeCertaintyScore * 0.3 +     // 30% weight on time
    priceCertaintyScore * 0.2      // 20% weight on price distance
  );

  // Determine final winning direction
  let finalWinningDirection = winningDirection;
  if (currentPrice && strikePrice && certainty > 0.8) {
    const priceDiff = currentPrice - strikePrice;
    // If price is far from strike and orderbook agrees, use price direction
    if (Math.abs(priceDiff / strikePrice) > 0.01) {
      if (priceDiff > 0 && (!winningDirection || winningDirection === 'UP')) {
        finalWinningDirection = 'UP';
      } else if (priceDiff < 0 && (!winningDirection || winningDirection === 'DOWN')) {
        finalWinningDirection = 'DOWN';
      }
    }
  }

  return {
    certainty: Math.min(1, Math.max(0, certainty)),
    winningDirection: finalWinningDirection,
    orderbookCertainty: obCertaintyScore,
    timeCertainty: timeCertaintyScore,
    priceCertainty: priceCertaintyScore,
    orderbookReason: orderbookCertainty.reason,
    timeReason,
    priceReason,
    reason: `Market certainty: ${(certainty * 100).toFixed(0)}% (Orderbook: ${(obCertaintyScore * 100).toFixed(0)}%, Time: ${(timeCertaintyScore * 100).toFixed(0)}%, Price: ${(priceCertaintyScore * 100).toFixed(0)}%)`
  };
}

/**
 * Check if current price vs strike price makes sense for the action
 * @param {number} currentPrice - Current BTC price
 * @param {number} strikePrice - Strike/opening price
 * @param {string} action - 'BUY_UP' or 'BUY_DOWN'
 * @returns {object} { valid: boolean, reason: string }
 */
function validateActionAgainstPrice(currentPrice, strikePrice, action) {
  if (!currentPrice || !strikePrice) {
    return { valid: true, reason: 'Price data not available' }; // Can't validate
  }

  const priceDiff = currentPrice - strikePrice;
  const priceDiffPercent = (priceDiff / strikePrice) * 100;

  if (action === 'BUY_UP') {
    // BUY_UP makes sense if:
    // 1. Price is below strike (needs to go up) OR
    // 2. Price is slightly above strike (can still go higher)
    if (priceDiffPercent < -2.0) {
      // Price is 2%+ below strike - good opportunity for UP
      return { valid: true, reason: 'Price below strike - UP opportunity' };
    } else if (priceDiffPercent > 2.0) {
      // Price is 2%+ above strike - UP already winning, less edge
      return { valid: false, reason: `Price ${priceDiffPercent.toFixed(1)}% above strike - UP already favorable` };
    } else {
      // Close to strike - neutral
      return { valid: true, reason: 'Price near strike - neutral' };
    }
  } else if (action === 'BUY_DOWN') {
    // BUY_DOWN makes sense if:
    // 1. Price is above strike (needs to go down) OR
    // 2. Price is slightly below strike (can still go lower)
    if (priceDiffPercent > 2.0) {
      // Price is 2%+ above strike - good opportunity for DOWN
      return { valid: true, reason: 'Price above strike - DOWN opportunity' };
    } else if (priceDiffPercent < -2.0) {
      // Price is 2%+ below strike - DOWN already winning, less edge
      return { valid: false, reason: `Price ${priceDiffPercent.toFixed(1)}% below strike - DOWN already favorable` };
    } else {
      // Close to strike - neutral
      return { valid: true, reason: 'Price near strike - neutral' };
    }
  }

  return { valid: true, reason: 'Unknown action' };
}

/**
 * Calculate edge based on FAIR VALUE vs market odds (mispricing detection)
 * This replaces the old "model vs market" approach with "fair value vs market"
 * Fair value is calculated from price position, time remaining, volatility, and orderbook state
 * @param {number} pUp - Model's probability (kept for reference, but not used for edge calculation)
 * @param {number} pmUp - Polymarket's mid-price probability of up
 * @param {object} options - Additional context
 * @param {string} options.marketId - Market condition ID
 * @param {number} options.currentPrice - Current BTC price
 * @param {number} options.strikePrice - Strike/opening price
 * @param {number} options.timeRemainingMs - Time remaining in milliseconds
 * @param {number} options.marketDurationMs - Total market duration
 * @param {object} options.orderbookUp - UP token orderbook
 * @param {object} options.orderbookDown - DOWN token orderbook
 * @returns {object} Edge calculation result (now based on mispricing, not model disagreement)
 */
function calculateEdge(pUp, pmUp, options = {}) {
  if (pmUp === null || pmUp === undefined) {
    return {
      edgeUp: 0,
      edgeDown: 0,
      action: 'NO_TRADE',
      reason: 'No Polymarket odds available',
      stable: false
    };
  }

  const {
    marketId = null,
    currentPrice = null,
    strikePrice = null,
    timeRemainingMs = null,
    marketDurationMs = null,
    orderbookUp = null,
    orderbookDown = null
  } = options;

  // STEP 1: Calculate fair value odds (what odds SHOULD be)
  // Get orderbook consolidation signal for fair value calculation
  const timeRemainingPercent = timeRemainingMs && marketDurationMs
    ? timeRemainingMs / marketDurationMs
    : 1.0;
  
  // Initialize orderbook tracker if needed
  if (marketId && orderbookTracker.marketId !== marketId) {
    orderbookTracker.initialize(marketId);
  }
  
  // Update orderbook tracker
  if (orderbookUp) {
    orderbookTracker.update('UP', orderbookUp);
  }
  if (orderbookDown) {
    orderbookTracker.update('DOWN', orderbookDown);
  }
  
  const consolidationSignal = orderbookTracker.getConsolidationSignal(timeRemainingPercent);
  
  // Calculate fair value odds
  const fairValue = calculateFairValueOdds(
    currentPrice,
    strikePrice,
    timeRemainingMs,
    marketDurationMs,
    consolidationSignal
  );

  // STEP 2: Detect mispricing (fair value vs market odds)
  const minMispricingThreshold = 0.05; // 5% minimum mispricing to trade
  const mispricing = detectMispricing(pmUp, fairValue.fairValueUp, minMispricingThreshold);

  // STEP 3: Calculate edge based on mispricing (not model disagreement)
  // Positive mispricingUp = Market undervalues UP → Buy UP
  // Positive mispricingDown = Market undervalues DOWN → Buy DOWN
  const edgeUp = mispricing.mispricingUp; // Fair value - Market odds (for UP)
  const edgeDown = mispricing.mispricingDown; // Fair value - Market odds (for DOWN)
  
  // Keep model probability for reference (but don't use for edge)
  const modelPUp = pUp;

  // Calculate orderbook depth scores
  const depthUp = orderbookUp ? calculateOrderbookDepth(orderbookUp) : 0.5; // Default if unknown
  const depthDown = orderbookDown ? calculateOrderbookDepth(orderbookDown) : 0.5;

  // Calculate time decay factor
  const timeDecayFactor = timeRemainingMs && marketDurationMs 
    ? calculateTimeDecay(timeRemainingMs, marketDurationMs)
    : 1.0; // Default: full opportunity if time unknown
  
  // Calculate market certainty (MOST CRITICAL for near-end trading)
  const marketCertainty = calculateMarketCertainty(
    orderbookUp,
    orderbookDown,
    timeRemainingMs,
    marketDurationMs,
    currentPrice,
    strikePrice
  );
  
  // Calculate market flexibility factor
  // When orderbook is consolidated on one side AND time is short, market becomes less flexible
  // This means odds won't adjust easily even if price moves
  function calculateMarketFlexibility(consolidationSignal, timeRemainingPercent, depthUp, depthDown) {
    // Calculate depth imbalance (how much one side dominates)
    const totalDepth = depthUp + depthDown;
    const depthImbalance = totalDepth > 0 
      ? Math.abs(depthUp - depthDown) / totalDepth 
      : 0; // 0 = balanced, 1 = completely one-sided
    
    // Strong consolidation = low flexibility
    const consolidationStrength = Math.abs(consolidationSignal.strength);
    const consolidationFactor = consolidationStrength > 0.3 ? (1 - consolidationStrength) : 1.0;
    
    // Depth imbalance reduces flexibility (especially near end)
    const imbalancePenalty = depthImbalance * (1 - timeRemainingPercent); // More penalty near end
    
    // Time factor: less flexibility as time runs out
    const timeFlexibility = Math.pow(timeRemainingPercent, 0.5); // Square root curve
    
    // Combined flexibility (0-1, where 1 = fully flexible)
    const flexibility = consolidationFactor * (1 - imbalancePenalty) * timeFlexibility;
    
    return {
      flexibility: Math.max(0, Math.min(1, flexibility)),
      depthImbalance,
      consolidationStrength,
      timeFlexibility,
      reason: flexibility < 0.3 
        ? `Low flexibility: ${(consolidationStrength * 100).toFixed(0)}% consolidation, ${(depthImbalance * 100).toFixed(0)}% depth imbalance, ${(timeRemainingPercent * 100).toFixed(0)}% time remaining`
        : flexibility < 0.6
        ? `Moderate flexibility: Market may adjust slowly`
        : `Good flexibility: Market can adjust`
    };
  }
  
  const marketFlexibility = calculateMarketFlexibility(consolidationSignal, timeRemainingPercent, depthUp, depthDown);
  
  // Calculate price movement feasibility
  // Check if price can realistically move enough to change outcome in remaining time
  function calculatePriceMovementFeasibility(currentPrice, strikePrice, timeRemainingPercent, marketDurationMs) {
    if (!currentPrice || !strikePrice || !timeRemainingPercent) {
      return { feasible: true, reason: 'Price data not available' };
    }
    
    const priceDiff = currentPrice - strikePrice;
    const priceDiffPercent = Math.abs(priceDiff / strikePrice) * 100;
    
    // Estimate required price movement
    // If price is above strike, DOWN needs price to drop below strike
    // If price is below strike, UP needs price to rise above strike
    const requiredMovementPercent = priceDiffPercent; // Need to cross strike
    
    // Estimate market timeframe volatility (use market duration as proxy)
    // Shorter markets (15m) have higher volatility, longer markets (daily) have lower
    const marketHours = marketDurationMs / (1000 * 60 * 60);
    let typicalVolatilityPercent = 0.5; // Default 0.5% per hour
    
    if (marketHours <= 0.5) {
      typicalVolatilityPercent = 2.0; // 15m markets: 2% volatility
    } else if (marketHours <= 1) {
      typicalVolatilityPercent = 1.5; // 1h markets: 1.5% volatility
    } else if (marketHours <= 4) {
      typicalVolatilityPercent = 1.0; // 4h markets: 1% volatility
    } else {
      typicalVolatilityPercent = 0.5; // Daily+: 0.5% volatility
    }
    
    // Calculate expected price movement in remaining time
    const remainingHours = (timeRemainingPercent * marketHours);
    const expectedMovementPercent = typicalVolatilityPercent * remainingHours;
    
    // Feasibility: can we expect price to move enough?
    const movementRatio = expectedMovementPercent / Math.max(requiredMovementPercent, 0.1);
    const feasible = movementRatio >= 1.0; // Need at least 1x expected movement
    
    return {
      feasible,
      requiredMovementPercent,
      expectedMovementPercent,
      movementRatio,
      priceDiffPercent,
      remainingHours,
      reason: feasible
        ? `Price movement feasible: Need ${requiredMovementPercent.toFixed(2)}%, expect ${expectedMovementPercent.toFixed(2)}%`
        : `Price movement unlikely: Need ${requiredMovementPercent.toFixed(2)}%, but only expect ${expectedMovementPercent.toFixed(2)}% in remaining time`
    };
  }
  
  const priceFeasibility = calculatePriceMovementFeasibility(
    currentPrice, 
    strikePrice, 
    timeRemainingPercent, 
    marketDurationMs
  );

  // Adjust edge based on orderbook depth and time decay
  // Lower depth or less time = reduce edge confidence
  let adjustedEdgeUp = edgeUp * depthUp * timeDecayFactor;
  let adjustedEdgeDown = edgeDown * depthDown * timeDecayFactor;

  // Apply market flexibility penalty
  // Low flexibility = market won't adjust easily, so reduce edge confidence
  const flexibilityPenalty = 1 - (marketFlexibility.flexibility * 0.5); // Up to 50% penalty
  adjustedEdgeUp *= (1 - flexibilityPenalty);
  adjustedEdgeDown *= (1 - flexibilityPenalty);

  // Apply price movement feasibility penalty
  // If price can't realistically move enough, reduce edge confidence
  if (!priceFeasibility.feasible) {
    const feasibilityPenalty = 0.4; // 40% penalty if movement not feasible
    adjustedEdgeUp *= (1 - feasibilityPenalty);
    adjustedEdgeDown *= (1 - feasibilityPenalty);
  }

  // Apply consolidation signal adjustment
  // BUT: Only if market has flexibility OR consolidation is very strong
  // If market is inflexible, consolidation signal may be misleading
  if (marketFlexibility.flexibility > 0.3 || consolidationSignal.strength > 0.6) {
    if (consolidationSignal.signal === 'UP' && consolidationSignal.strength > 0.3) {
      // Scale adjustment by flexibility
      const adjustmentScale = Math.min(1, marketFlexibility.flexibility * 2);
      adjustedEdgeUp += consolidationSignal.strength * 0.15 * adjustmentScale;
      adjustedEdgeDown -= consolidationSignal.strength * 0.10 * adjustmentScale;
    } else if (consolidationSignal.signal === 'DOWN' && consolidationSignal.strength > 0.3) {
      const adjustmentScale = Math.min(1, marketFlexibility.flexibility * 2);
      adjustedEdgeDown += consolidationSignal.strength * 0.15 * adjustmentScale;
      adjustedEdgeUp -= consolidationSignal.strength * 0.10 * adjustmentScale;
    }
  }
  
  // Market efficiency adjustment: Near end with consolidated orderbook, trust market more
  // If time < 20% AND consolidation > 50% AND flexibility < 40%, reduce edge
  if (timeRemainingPercent < 0.2 && consolidationSignal.strength > 0.5 && marketFlexibility.flexibility < 0.4) {
    const efficiencyPenalty = 0.3; // 30% penalty - market odds likely accurate
    adjustedEdgeUp *= (1 - efficiencyPenalty);
    adjustedEdgeDown *= (1 - efficiencyPenalty);
  }

  // CRITICAL: Near-end market certainty penalties (MOST IMPORTANT)
  // Apply exponential penalties based on time remaining and market certainty
  if (timeRemainingMs && marketDurationMs && marketCertainty.certainty > 0.8) {
    const timeRemainingMinutes = timeRemainingMs / (1000 * 60);
    let penaltyMultiplier = 1.0;
    let penaltyReason = '';
    
    // Calculate penalty multiplier based on time remaining
    if (timeRemainingMinutes < 2) {
      penaltyMultiplier = 0.1; // 10x penalty (reduce edge by 90%)
      penaltyReason = `Less than 2 minutes remaining - 10x penalty applied`;
    } else if (timeRemainingMinutes < 5) {
      penaltyMultiplier = 0.2; // 5x penalty (reduce edge by 80%)
      penaltyReason = `Less than 5 minutes remaining - 5x penalty applied`;
    } else if (timeRemainingMinutes < 10) {
      penaltyMultiplier = 0.5; // 2x penalty (reduce edge by 50%)
      penaltyReason = `Less than 10 minutes remaining - 2x penalty applied`;
    }
    
    // Apply penalty to opposite direction trades
    if (marketCertainty.winningDirection === 'UP') {
      // UP is winning - heavily penalize DOWN trades
      adjustedEdgeDown *= penaltyMultiplier;
      if (penaltyMultiplier < 1) {
        penaltyReason += ` | DOWN trades penalized (UP winning with ${(marketCertainty.certainty * 100).toFixed(0)}% certainty)`;
      }
    } else if (marketCertainty.winningDirection === 'DOWN') {
      // DOWN is winning - heavily penalize UP trades
      adjustedEdgeUp *= penaltyMultiplier;
      if (penaltyMultiplier < 1) {
        penaltyReason += ` | UP trades penalized (DOWN winning with ${(marketCertainty.certainty * 100).toFixed(0)}% certainty)`;
      }
    }
    
    // Store penalty info for reporting
    marketCertainty.penaltyMultiplier = penaltyMultiplier;
    marketCertainty.penaltyReason = penaltyReason;
  }
  
  // Complete block if certainty > 0.95 and time < 5%
  if (marketCertainty.certainty > 0.95 && timeRemainingPercent < 0.05) {
    if (marketCertainty.winningDirection === 'UP') {
      adjustedEdgeDown = 0; // Complete block DOWN trades
    } else if (marketCertainty.winningDirection === 'DOWN') {
      adjustedEdgeUp = 0; // Complete block UP trades
    }
    marketCertainty.blocked = true;
    marketCertainty.blockReason = `Market certainty ${(marketCertainty.certainty * 100).toFixed(0)}% with < 5% time - ${marketCertainty.winningDirection} trades blocked`;
  }

  // Check position limits
  const maxPositions = getMaxPositionsPerMarket();
  let canBuyUp = true;
  let canBuyDown = true;
  let positionLimitReason = '';

  if (marketId) {
    const upCheck = positionTracker.canAddPosition(marketId, 'UP', maxPositions);
    const downCheck = positionTracker.canAddPosition(marketId, 'DOWN', maxPositions);
    
    canBuyUp = upCheck.allowed;
    canBuyDown = downCheck.allowed;
    
    if (!canBuyUp && !canBuyDown) {
      positionLimitReason = `Position limits reached: ${upCheck.currentCount} UP, ${downCheck.currentCount} DOWN`;
    } else if (!canBuyUp) {
      positionLimitReason = upCheck.reason;
    } else if (!canBuyDown) {
      positionLimitReason = downCheck.reason;
    }
  }

  // Validate action against current price vs strike price
  // Enhanced validation considering time, feasibility, and market flexibility
  let priceValidationUp = { valid: true };
  let priceValidationDown = { valid: true };
  let priceProximityToStrike = null; // How close price is to strike (0-1, 1 = very close)

  if (currentPrice && strikePrice) {
    const priceDiff = currentPrice - strikePrice;
    const priceDiffAbs = Math.abs(priceDiff);
    const priceDiffPercent = (priceDiffAbs / strikePrice) * 100;
    priceProximityToStrike = Math.max(0, 1 - (priceDiffPercent / 5)); // Close if within 5%
    
    priceValidationUp = validateActionAgainstPrice(currentPrice, strikePrice, 'BUY_UP');
    priceValidationDown = validateActionAgainstPrice(currentPrice, strikePrice, 'BUY_DOWN');
    
    // CRITICAL: Near market end with heavily consolidated odds and price already favorable
    // Don't recommend the losing side - market has already decided
    const veryCloseToEnd = timeRemainingPercent < 0.05; // Less than 5% time remaining (e.g., 2 min in 15m market)
    const oddsHeavilyConsolidated = pmUp > 0.90 || pmUp < 0.10; // 90%+ on one side
    const priceFarFromStrike = priceDiffPercent > 1.0; // More than 1% away from strike
    
    if (veryCloseToEnd && oddsHeavilyConsolidated) {
      // Market is about to close and odds are heavily consolidated
      if (pmUp > 0.90 && currentPrice > strikePrice && priceDiffPercent > 0.5) {
        // UP is heavily favored (90%+), price is above strike, and significantly so
        priceValidationDown = {
          valid: false,
          reason: `Market closing: UP at ${(pmUp * 100).toFixed(1)}% with price $${priceDiff.toFixed(2)} above strike - DOWN cannot win`
        };
      } else if (pmUp < 0.10 && currentPrice < strikePrice && priceDiffPercent > 0.5) {
        // DOWN is heavily favored (90%+), price is below strike, and significantly so
        priceValidationUp = {
          valid: false,
          reason: `Market closing: DOWN at ${((1 - pmUp) * 100).toFixed(1)}% with price $${Math.abs(priceDiff).toFixed(2)} below strike - UP cannot win`
        };
      }
    }
    
    // Enhanced validation: Check if price movement is feasible AND market is flexible
    // For BUY_UP: Price needs to be below strike OR close enough to move above
    if (currentPrice < strikePrice) {
      // Price below strike - UP is feasible if movement is possible
      if (!priceFeasibility.feasible && timeRemainingPercent < 0.3) {
        priceValidationUp = { 
          valid: false, 
          reason: `Price movement not feasible: Need ${priceFeasibility.requiredMovementPercent.toFixed(2)}% move but only expect ${priceFeasibility.expectedMovementPercent.toFixed(2)}%` 
        };
      }
    } else if (currentPrice > strikePrice * 1.02) {
      // Price is 2%+ above strike - UP already winning, but check if DOWN can reverse
      const priceDiffAbove = ((currentPrice - strikePrice) / strikePrice) * 100;
      if (timeRemainingPercent < 0.2 && marketFlexibility.flexibility < 0.4) {
        // Near end, low flexibility - DOWN unlikely to reverse
        priceValidationDown = { 
          valid: false, 
          reason: `Price ${priceDiffAbove.toFixed(2)}% above strike with low market flexibility - DOWN reversal unlikely` 
        };
      }
    }
    
    // For BUY_DOWN: Price needs to be above strike OR close enough to move below
    if (currentPrice > strikePrice) {
      // Price above strike - DOWN is feasible if movement is possible
      if (!priceFeasibility.feasible && timeRemainingPercent < 0.3) {
        priceValidationDown = { 
          valid: false, 
          reason: `Price movement not feasible: Need ${priceFeasibility.requiredMovementPercent.toFixed(2)}% move but only expect ${priceFeasibility.expectedMovementPercent.toFixed(2)}%` 
        };
      }
    } else if (currentPrice < strikePrice * 0.98) {
      // Price is 2%+ below strike - DOWN already winning, but check if UP can reverse
      const priceDiffBelow = Math.abs(((currentPrice - strikePrice) / strikePrice) * 100);
      if (timeRemainingPercent < 0.2 && marketFlexibility.flexibility < 0.4) {
        // Near end, low flexibility - UP unlikely to reverse
        priceValidationUp = { 
          valid: false, 
          reason: `Price ${priceDiffBelow.toFixed(2)}% below strike with low market flexibility - UP reversal unlikely` 
        };
      }
    }
    
    // Override validation if orderbook strongly consolidating AND market has flexibility AND price is close to strike
    // BUT: Don't override if market is very close to end with heavily consolidated odds
    if (priceProximityToStrike > 0.5 && timeRemainingPercent < 0.3 && marketFlexibility.flexibility > 0.4 && !veryCloseToEnd) {
      // Price is within 2.5% of strike, less than 30% time remaining, but market still flexible AND not too close to end
      if (consolidationSignal.signal === 'UP' && consolidationSignal.strength > 0.5) {
        priceValidationUp = { valid: true, reason: 'Orderbook consolidating UP with market flexibility - overriding price validation (price close to strike)' };
      } else if (consolidationSignal.signal === 'DOWN' && consolidationSignal.strength > 0.5) {
        priceValidationDown = { valid: true, reason: 'Orderbook consolidating DOWN with market flexibility - overriding price validation (price close to strike)' };
      }
    }
  }

  // Store in history for stability
  const edgeRecord = {
    edgeUp: adjustedEdgeUp,
    edgeDown: adjustedEdgeDown,
    timestamp: Date.now()
  };
  
  edgeHistory.push(edgeRecord);
  if (edgeHistory.length > HISTORY_SIZE * 2) {
    edgeHistory.shift(); // Keep only recent history
  }

  // Check for stability: require consistent signal over last N iterations
  const recentHistory = edgeHistory.slice(-HISTORY_SIZE);
  let stableAction = null;
  let stableEdge = 0;

  if (recentHistory.length >= HISTORY_SIZE) {
    // Count consistent signals
    const upSignals = recentHistory.filter(e => e.edgeUp > MIN_EDGE_THRESHOLD).length;
    const downSignals = recentHistory.filter(e => e.edgeDown > MIN_EDGE_THRESHOLD).length;

    if (upSignals >= HISTORY_SIZE - 1 && canBuyUp && priceValidationUp.valid) {
      // Stable BUY_UP signal
      stableAction = 'BUY_UP';
      stableEdge = recentHistory.reduce((sum, e) => sum + e.edgeUp, 0) / recentHistory.length;
    } else if (downSignals >= HISTORY_SIZE - 1 && canBuyDown && priceValidationDown.valid) {
      // Stable BUY_DOWN signal
      stableAction = 'BUY_DOWN';
      stableEdge = recentHistory.reduce((sum, e) => sum + e.edgeDown, 0) / recentHistory.length;
    }
  }

  // Initialize signal tracker if market changed
  if (marketId && (signalTracker.marketId !== marketId)) {
    if (timeRemainingMs && marketDurationMs) {
      const now = Date.now();
      signalTracker.initialize(
        marketId,
        now - (marketDurationMs - timeRemainingMs),
        now + timeRemainingMs
      );
    }
  }

  // Determine action based on MISPRICING (not signal tracker)
  // Only trade if mispricing is detected and significant
  let action = 'NO_TRADE';
  let reason = '';
  
  if (mispricing.isMispriced && mispricing.direction) {
    if (mispricing.direction === 'UP' && adjustedEdgeUp > minMispricingThreshold) {
      action = 'BUY_UP';
      reason = mispricing.reason;
    } else if (mispricing.direction === 'DOWN' && adjustedEdgeDown > minMispricingThreshold) {
      action = 'BUY_DOWN';
      reason = mispricing.reason;
    } else {
      action = 'NO_TRADE';
      reason = `Mispricing detected but adjusted edge below threshold: ${mispricing.reason}`;
    }
  } else {
    action = 'NO_TRADE';
    reason = mispricing.reason || 'No significant mispricing detected';
  }
  
  // Update signal tracker for reference (but don't use for action determination)
  const signalState = signalTracker.update(adjustedEdgeUp, adjustedEdgeDown, timeRemainingMs);
  
  // CRITICAL CHECK: Near market end with heavily consolidated odds
  // If market odds are 90%+ on one side and we're very close to end (< 5% time), 
  // don't recommend the losing side - market has already decided
  const veryCloseToEnd = timeRemainingPercent < 0.05; // Less than 5% time (e.g., 2 min in 15m market)
  const oddsHeavilyConsolidated = pmUp > 0.90 || pmUp < 0.10;
  
  if (veryCloseToEnd && oddsHeavilyConsolidated) {
    if (pmUp > 0.90 && action === 'BUY_DOWN') {
      // Market is 90%+ UP and we're recommending DOWN - block it
      action = 'NO_TRADE';
      reason = `Market closing: UP odds at ${(pmUp * 100).toFixed(1)}% - DOWN cannot win with ${(timeRemainingPercent * 100).toFixed(1)}% time remaining`;
    } else if (pmUp < 0.10 && action === 'BUY_UP') {
      // Market is 90%+ DOWN and we're recommending UP - block it
      action = 'NO_TRADE';
      reason = `Market closing: DOWN odds at ${((1 - pmUp) * 100).toFixed(1)}% - UP cannot win with ${(timeRemainingPercent * 100).toFixed(1)}% time remaining`;
    }
  }
  
  // Override if position limits prevent trading
  if (action === 'BUY_UP' && !canBuyUp) {
    action = 'NO_TRADE';
    reason = `Signal UP but ${positionLimitReason}`;
  } else if (action === 'BUY_DOWN' && !canBuyDown) {
    action = 'NO_TRADE';
    reason = `Signal DOWN but ${positionLimitReason}`;
  }
  
  // Override if price validation fails (unless orderbook override applies)
  if (action === 'BUY_UP' && !priceValidationUp.valid) {
    action = 'NO_TRADE';
    reason = `Signal UP but ${priceValidationUp.reason}`;
  } else if (action === 'BUY_DOWN' && !priceValidationDown.valid) {
    action = 'NO_TRADE';
    reason = `Signal DOWN but ${priceValidationDown.reason}`;
  }
  
  // Check for exit signals based on orderbook consolidation
  // Get current positions to check if we should exit
  let exitRecommendations = {
    up: null,
    down: null
  };
  
  if (marketId) {
    const upPositions = positionTracker.countPositions(marketId, 'UP');
    const downPositions = positionTracker.countPositions(marketId, 'DOWN');
    
    if (upPositions > 0) {
      exitRecommendations.up = orderbookTracker.shouldExitPosition('UP', timeRemainingPercent);
    }
    if (downPositions > 0) {
      exitRecommendations.down = orderbookTracker.shouldExitPosition('DOWN', timeRemainingPercent);
    }
  }
  
  const isStable = action !== 'NO_TRADE' && (action === 'BUY_UP' || action === 'BUY_DOWN');

  return {
    edgeUp: parseFloat(adjustedEdgeUp.toFixed(4)),
    edgeDown: parseFloat(adjustedEdgeDown.toFixed(4)),
    rawEdgeUp: parseFloat(edgeUp.toFixed(4)),
    rawEdgeDown: parseFloat(edgeDown.toFixed(4)),
    // Fair value and mispricing (NEW - core of algorithm)
    fairValue: {
      fairValueUp: fairValue.fairValueUp,
      fairValueDown: fairValue.fairValueDown,
      reason: fairValue.reason,
      components: fairValue.components,
      movementEstimate: fairValue.movementEstimate
    },
    mispricing: {
      isMispriced: mispricing.isMispriced,
      mispricingUp: mispricing.mispricingUp,
      mispricingDown: mispricing.mispricingDown,
      direction: mispricing.direction,
      reason: mispricing.reason,
      fairValueUp: mispricing.fairValueUp,
      marketOddsUp: mispricing.marketOddsUp
    },
    // Model probability (kept for reference, not used for edge)
    pUp: modelPUp,
    pmUp,
    action,
    reason,
    stable: isStable,
    // Signal tracker state
    signalPosition: signalState.position,
    signalAdjustedPosition: signalState.adjustedPosition,
    signalMomentum: signalState.momentum,
    signalTimeBoost: signalState.timeBoost,
    signalBarChart: signalTracker.getBarChart(50),
    signalHistory: signalState.history,
    // Orderbook consolidation
    orderbookConsolidation: {
      signal: consolidationSignal.signal,
      strength: consolidationSignal.strength,
      reason: consolidationSignal.reason,
      upTrend: consolidationSignal.upTrend,
      downTrend: consolidationSignal.downTrend,
      upDepth: consolidationSignal.upDepth,
      downDepth: consolidationSignal.downDepth,
      upPercent: consolidationSignal.upPercent,
      downPercent: consolidationSignal.downPercent,
      consolidationWeight: consolidationSignal.consolidationWeight
    },
    // Market flexibility
    marketFlexibility: {
      flexibility: marketFlexibility.flexibility,
      depthImbalance: marketFlexibility.depthImbalance,
      consolidationStrength: marketFlexibility.consolidationStrength,
      timeFlexibility: marketFlexibility.timeFlexibility,
      reason: marketFlexibility.reason
    },
    // Price movement feasibility
    priceFeasibility: {
      feasible: priceFeasibility.feasible,
      requiredMovementPercent: priceFeasibility.requiredMovementPercent,
      expectedMovementPercent: priceFeasibility.expectedMovementPercent,
      movementRatio: priceFeasibility.movementRatio,
      priceDiffPercent: priceFeasibility.priceDiffPercent,
      remainingHours: priceFeasibility.remainingHours,
      reason: priceFeasibility.reason
    },
    // Exit recommendations
    exitRecommendations,
    // Existing factors
    orderbookDepth: {
      up: depthUp,
      down: depthDown
    },
    timeDecayFactor,
    priceProximityToStrike,
    positionLimits: {
      canBuyUp,
      canBuyDown,
      upCount: marketId ? positionTracker.countPositions(marketId, 'UP') : 0,
      downCount: marketId ? positionTracker.countPositions(marketId, 'DOWN') : 0
    },
    priceValidation: {
      up: priceValidationUp,
      down: priceValidationDown
    },
    // Market certainty (MOST CRITICAL for near-end trading)
    marketCertainty: {
      certainty: marketCertainty.certainty,
      winningDirection: marketCertainty.winningDirection,
      orderbookCertainty: marketCertainty.orderbookCertainty,
      timeCertainty: marketCertainty.timeCertainty,
      priceCertainty: marketCertainty.priceCertainty,
      reason: marketCertainty.reason,
      orderbookReason: marketCertainty.orderbookReason,
      timeReason: marketCertainty.timeReason,
      priceReason: marketCertainty.priceReason,
      penaltyMultiplier: marketCertainty.penaltyMultiplier || 1.0,
      penaltyReason: marketCertainty.penaltyReason || '',
      blocked: marketCertainty.blocked || false,
      blockReason: marketCertainty.blockReason || ''
    },
    timestamp: Date.now()
  };
}

/**
 * Clear edge history (call when switching markets)
 * @param {string} marketId - Market ID to clear (optional, clears all if not provided)
 */
function clearEdgeHistory(marketId = null) {
  edgeHistory.length = 0;
  signalTracker.reset();
  orderbookTracker.reset();
  if (marketId) {
    recommendationTracker.reset(marketId);
    const recommendationPerformance = require('./recommendation_performance');
    recommendationPerformance.reset(marketId);
  } else {
    recommendationTracker.reset();
    const recommendationPerformance = require('./recommendation_performance');
    recommendationPerformance.reset();
  }
}

module.exports = {
  calculateEdge,
  clearEdgeHistory
};

