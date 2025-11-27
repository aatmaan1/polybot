/**
 * MODULE 2: Edge calculation
 * Compares prediction (p_up) to Polymarket mid price (pm_up)
 * Returns edge and action recommendation with stability, orderbook depth, and time decay considerations
 */

const { getMaxPositionsPerMarket } = require('../bot/trading_rules');
const positionTracker = require('../bot/position_tracker');
const signalTracker = require('./signal_tracker');
const orderbookTracker = require('./orderbook_tracker');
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
 * Calculate edge between model prediction and market odds
 * Enhanced with stability, orderbook depth, time decay, and position limits
 * @param {number} pUp - Model's probability of beating strike price
 * @param {number} pmUp - Polymarket's mid-price probability of up
 * @param {object} options - Additional context
 * @param {string} options.marketId - Market condition ID
 * @param {number} options.currentPrice - Current BTC price
 * @param {number} options.strikePrice - Strike/opening price
 * @param {number} options.timeRemainingMs - Time remaining in milliseconds
 * @param {number} options.marketDurationMs - Total market duration
 * @param {object} options.orderbookUp - UP token orderbook
 * @param {object} options.orderbookDown - DOWN token orderbook
 * @returns {object} Edge calculation result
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

  // Base edge calculation
  const edgeUp = pUp - pmUp;
  const edgeDown = (1 - pUp) - (1 - pmUp); // Equivalent to pmUp - pUp

  // Initialize orderbook tracker if market changed
  if (marketId && orderbookTracker.marketId !== marketId) {
    orderbookTracker.initialize(marketId);
  }

  // Update orderbook tracker with current orderbooks
  if (orderbookUp) {
    orderbookTracker.update('UP', orderbookUp);
  }
  if (orderbookDown) {
    orderbookTracker.update('DOWN', orderbookDown);
  }

  // Calculate orderbook depth scores
  const depthUp = orderbookUp ? calculateOrderbookDepth(orderbookUp) : 0.5; // Default if unknown
  const depthDown = orderbookDown ? calculateOrderbookDepth(orderbookDown) : 0.5;

  // Calculate time decay factor
  const timeDecayFactor = timeRemainingMs && marketDurationMs 
    ? calculateTimeDecay(timeRemainingMs, marketDurationMs)
    : 1.0; // Default: full opportunity if time unknown

  // Calculate time remaining as percentage
  const timeRemainingPercent = timeRemainingMs && marketDurationMs
    ? timeRemainingMs / marketDurationMs
    : 1.0;

  // Get orderbook consolidation signal
  const consolidationSignal = orderbookTracker.getConsolidationSignal(timeRemainingPercent);
  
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

  // Update signal tracker with cumulative position
  const signalState = signalTracker.update(adjustedEdgeUp, adjustedEdgeDown, timeRemainingMs);
  
  // Use signal tracker's action if position limits allow
  let action = signalState.action;
  let reason = signalState.reason;
  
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
    pUp,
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
    timestamp: Date.now()
  };
}

/**
 * Clear edge history (call when switching markets)
 */
function clearEdgeHistory() {
  edgeHistory.length = 0;
  signalTracker.reset();
  orderbookTracker.reset();
}

module.exports = {
  calculateEdge,
  clearEdgeHistory
};

