/**
 * MODULE 2: Recommendation Tracker
 * Tracks active recommendations and provides HOLD/EXIT/NEW actions
 * Ensures recommendations are accountable - once suggested, tracked until market ends or exited
 */

const { getThreshold } = require('../utils/config');

class RecommendationTracker {
  constructor() {
    // Active recommendations: { marketId: [{ id, direction, timestamp, entryPrice, reason, status }] }
    this.recommendations = {};
    
    // Configuration
    this.minHoldTimeMs = (getThreshold('minHoldTimeSeconds') || 60) * 1000; // Default 60 seconds
    this.edgeFlipThreshold = getThreshold('edgeFlipThreshold') || 0.08; // 8% edge flip to exit
    this.recommendationCounter = 0;
  }

  /**
   * Initialize tracker for a market
   * @param {string} marketId - Market condition ID
   */
  initialize(marketId) {
    if (!this.recommendations[marketId]) {
      this.recommendations[marketId] = [];
    }
  }

  /**
   * Reset tracker (when market expires or switching markets)
   * @param {string} marketId - Market condition ID
   */
  reset(marketId) {
    if (marketId) {
      delete this.recommendations[marketId];
    } else {
      this.recommendations = {};
    }
  }

  /**
   * Add a new recommendation
   * @param {string} marketId - Market condition ID
   * @param {string} direction - 'UP' or 'DOWN'
   * @param {number} entryPrice - Current market price when recommended
   * @param {string} reason - Reason for recommendation
   * @returns {object} Recommendation object
   */
  addRecommendation(marketId, direction, entryPrice, reason) {
    this.initialize(marketId);
    
    const recommendation = {
      id: ++this.recommendationCounter,
      marketId: marketId, // Store marketId for performance tracking
      direction: direction.toUpperCase(),
      timestamp: Date.now(),
      entryPrice,
      reason,
      status: 'ACTIVE'
    };
    
    this.recommendations[marketId].push(recommendation);
    return recommendation;
  }

  /**
   * Get active recommendations for a market
   * @param {string} marketId - Market condition ID
   * @returns {Array} Active recommendations
   */
  getActiveRecommendations(marketId) {
    if (!this.recommendations[marketId]) {
      return [];
    }
    return this.recommendations[marketId].filter(r => r.status === 'ACTIVE');
  }

  /**
   * Evaluate if a recommendation should be exited
   * @param {object} recommendation - Recommendation to evaluate
   * @param {object} currentEdge - Current edge calculation
   * @param {object} options - Additional context
   * @returns {object} { shouldExit: boolean, action: 'HOLD'|'EXIT', reason: string }
   */
  shouldExitRecommendation(recommendation, currentEdge, options = {}) {
    const {
      currentPrice = null,
      timeRemainingMs = null,
      marketCertainty = null,
      orderbookConsolidation = null
    } = options;

    const ageMs = Date.now() - recommendation.timestamp;
    const ageSeconds = ageMs / 1000;
    const direction = recommendation.direction;

    // 1. Check minimum hold time
    if (ageMs < this.minHoldTimeMs) {
      // Still within minimum hold period - check if edge completely flipped
      const oppositeDirection = direction === 'UP' ? 'DOWN' : 'UP';
      const currentEdgeForDirection = direction === 'UP' ? currentEdge.edgeUp : currentEdge.edgeDown;
      const oppositeEdge = direction === 'UP' ? currentEdge.edgeDown : currentEdge.edgeUp;
      
      // If opposite edge is STRONG and our edge is NEGATIVE, exit even within hold period
      if (oppositeEdge > this.edgeFlipThreshold && currentEdgeForDirection < 0) {
        return {
          shouldExit: true,
          action: 'EXIT',
          reason: `Edge flipped: ${oppositeDirection} now has ${(oppositeEdge * 100).toFixed(1)}% edge, ${direction} edge is ${(currentEdgeForDirection * 100).toFixed(1)}% (within hold period but clear reversal)`
        };
      }
      
      return {
        shouldExit: false,
        action: 'HOLD',
        reason: `Holding (${ageSeconds.toFixed(0)}s / ${(this.minHoldTimeMs / 1000).toFixed(0)}s minimum) - edge still valid`
      };
    }

    // 2. After minimum hold time, evaluate exit conditions
    
    // Check if edge flipped (opposite direction now has strong edge)
    const oppositeDirection = direction === 'UP' ? 'DOWN' : 'UP';
    const currentEdgeForDirection = direction === 'UP' ? currentEdge.edgeUp : currentEdge.edgeDown;
    const oppositeEdge = direction === 'UP' ? currentEdge.edgeDown : currentEdge.edgeUp;
    
    // Strong opposite edge = exit
    if (oppositeEdge > this.edgeFlipThreshold && currentEdgeForDirection < 0) {
      return {
        shouldExit: true,
        action: 'EXIT',
        reason: `Edge flipped: ${oppositeDirection} now has ${(oppositeEdge * 100).toFixed(1)}% edge, ${direction} edge is ${(currentEdgeForDirection * 100).toFixed(1)}%`
      };
    }
    
    // Edge disappeared (both directions weak)
    if (Math.abs(currentEdgeForDirection) < 0.03 && Math.abs(oppositeEdge) < 0.03) {
      return {
        shouldExit: true,
        action: 'EXIT',
        reason: `Edge disappeared: Both directions have weak edge (< 3%) - no clear signal`
      };
    }

    // 3. Market closing logic - exit if market certainty is high and we're on wrong side
    if (marketCertainty && marketCertainty.certainty > 0.9) {
      const winningDirection = marketCertainty.winningDirection;
      if (winningDirection && winningDirection !== direction) {
        return {
          shouldExit: true,
          action: 'EXIT',
          reason: `Market closing: ${winningDirection} is ${(marketCertainty.certainty * 100).toFixed(0)}% certain to win (${marketCertainty.reason})`
        };
      }
    }

    // 4. Orderbook consolidation - exit if orderbook strongly favors opposite direction
    if (orderbookConsolidation && orderbookConsolidation.signal === oppositeDirection) {
      if (orderbookConsolidation.strength > 0.6) {
        return {
          shouldExit: true,
          action: 'EXIT',
          reason: `Orderbook consolidating ${oppositeDirection}: ${(orderbookConsolidation.strength * 100).toFixed(0)}% strength (${orderbookConsolidation.reason})`
        };
      }
    }

    // 5. Time-based exit - if very close to end and edge is weak
    if (timeRemainingMs) {
      const timeRemainingPercent = timeRemainingMs / (15 * 60 * 1000); // Assuming 15m market
      if (timeRemainingPercent < 0.05 && Math.abs(currentEdgeForDirection) < 0.05) {
        return {
          shouldExit: true,
          action: 'EXIT',
          reason: `Near market end (< 5% time) with weak edge (${(currentEdgeForDirection * 100).toFixed(1)}%) - exiting`
        };
      }
    }

    // Default: HOLD
    return {
      shouldExit: false,
      action: 'HOLD',
      reason: `Holding ${direction} position: Edge ${(currentEdgeForDirection * 100).toFixed(1)}% (held for ${ageSeconds.toFixed(0)}s)`
    };
  }

  /**
   * Evaluate all active recommendations and determine actions
   * @param {string} marketId - Market condition ID
   * @param {object} currentEdge - Current edge calculation
   * @param {object} options - Additional context
   * @returns {Array} Array of { recommendation, action, reason }
   */
  evaluateRecommendations(marketId, currentEdge, options = {}) {
    this.initialize(marketId);
    
    const activeRecommendations = this.getActiveRecommendations(marketId);
    const evaluations = [];
    
    for (const recommendation of activeRecommendations) {
      const evaluation = this.shouldExitRecommendation(recommendation, currentEdge, options);
      evaluations.push({
        recommendation,
        action: evaluation.action,
        reason: evaluation.reason,
        shouldExit: evaluation.shouldExit
      });
      
      // Mark as exited if should exit
      if (evaluation.shouldExit) {
        recommendation.status = 'EXITED';
        recommendation.exitTimestamp = Date.now();
        recommendation.exitReason = evaluation.reason;
      }
    }
    
    return evaluations;
  }

  /**
   * Check if we can add a new recommendation (not conflicting with existing)
   * @param {string} marketId - Market condition ID
   * @param {string} direction - 'UP' or 'DOWN'
   * @returns {object} { canAdd: boolean, reason: string, conflictingRecommendations: Array }
   */
  canAddRecommendation(marketId, direction) {
    this.initialize(marketId);
    
    const activeRecommendations = this.getActiveRecommendations(marketId);
    const oppositeDirection = direction === 'UP' ? 'DOWN' : 'UP';
    
    // Check for conflicting recommendations (opposite direction)
    const conflicting = activeRecommendations.filter(r => r.direction === oppositeDirection);
    
    if (conflicting.length > 0) {
      return {
        canAdd: false,
        reason: `Cannot add ${direction} recommendation: ${conflicting.length} active ${oppositeDirection} recommendation(s) exist`,
        conflictingRecommendations: conflicting
      };
    }
    
    // Check for same direction (can add if within limits)
    const sameDirection = activeRecommendations.filter(r => r.direction === direction);
    
    return {
      canAdd: true,
      reason: `Can add ${direction} recommendation (${sameDirection.length} existing ${direction} recommendations)`,
      conflictingRecommendations: [],
      existingSameDirection: sameDirection
    };
  }

  /**
   * Get summary of recommendations for a market
   * @param {string} marketId - Market condition ID
   * @returns {object} Summary
   */
  getSummary(marketId) {
    this.initialize(marketId);
    
    const all = this.recommendations[marketId] || [];
    const active = all.filter(r => r.status === 'ACTIVE');
    const exited = all.filter(r => r.status === 'EXITED');
    
    return {
      total: all.length,
      active: active.length,
      exited: exited.length,
      activeRecommendations: active,
      exitedRecommendations: exited
    };
  }
}

// Create singleton instance
const recommendationTracker = new RecommendationTracker();

module.exports = recommendationTracker;

