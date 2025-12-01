/**
 * MODULE 4: Trading strategy
 * Converts edges → trading signals with position accountability
 * Provides human-readable recommendations for existing and new positions
 */

const { getThreshold } = require('../utils/config');
const { calculateEdge } = require('../model/edge');
const recommendationTracker = require('../model/recommendation_tracker');
const recommendationPerformance = require('../model/recommendation_performance');
const recommendationLogger = require('../model/recommendation_logger');

/**
 * Format human-readable recommendation text
 * @param {object} evaluation - Recommendation evaluation result
 * @returns {string} Human-readable text
 */
function formatRecommendationText(evaluation) {
  const rec = evaluation.recommendation;
  const ageSeconds = Math.floor((Date.now() - rec.timestamp) / 1000);
  const ageMinutes = Math.floor(ageSeconds / 60);
  const ageDisplay = ageMinutes > 0 ? `${ageMinutes}m ${ageSeconds % 60}s` : `${ageSeconds}s`;
  
  return `Position #${rec.id} (${rec.direction}): ${evaluation.action} - ${evaluation.reason} (held for ${ageDisplay})`;
}

/**
 * Format human-readable new recommendation text
 * @param {object} recommendation - New recommendation
 * @param {number} edge - Edge value
 * @returns {string} Human-readable text
 */
function formatNewRecommendationText(recommendation, edge) {
  return `NEW Position #${recommendation.id} (${recommendation.direction}): BUY - ${recommendation.reason} (Edge: ${(edge * 100).toFixed(1)}%)`;
}

/**
 * Process edge and generate accountable recommendations
 * FIRST evaluates existing recommendations, THEN checks for new ones
 * @param {object} prediction - Prediction object with pUp, strikePrice, currentPrice
 * @param {number} marketOdds - Market odds (pmUp)
 * @param {object} options - Additional context for edge calculation
 * @returns {object} Structured recommendations with human-readable text
 */
function processEdge(prediction, marketOdds, options = {}) {
  const marketId = options.marketId;
  
  // Calculate edge
  const edge = calculateEdge(prediction.pUp, marketOdds, {
    marketId: options.marketId,
    currentPrice: prediction.currentPrice || options.currentPrice,
    strikePrice: prediction.strikePrice || options.strikePrice,
    timeRemainingMs: options.timeRemainingMs,
    marketDurationMs: options.marketDurationMs,
    orderbookUp: options.orderbookUp,
    orderbookDown: options.orderbookDown
  });

  // Initialize recommendation tracker for this market
  if (marketId) {
    recommendationTracker.initialize(marketId);
  }

  // Initialize performance tracker for this market
  if (marketId) {
    recommendationPerformance.initialize(marketId);
  }

  // STEP 1: Evaluate existing recommendations FIRST
  const existingEvaluations = marketId 
    ? recommendationTracker.evaluateRecommendations(marketId, edge, {
        currentPrice: prediction.currentPrice || options.currentPrice,
        timeRemainingMs: options.timeRemainingMs,
        marketCertainty: edge.marketCertainty,
        orderbookConsolidation: edge.orderbookConsolidation
      })
    : [];

  // Update performance for all existing recommendations
  const currentOdds = marketOdds; // Current market odds
  const performanceRecords = [];
  
  for (const evaluation of existingEvaluations) {
    const rec = evaluation.recommendation;
    
    // Get or create performance record
    let perfRecord = recommendationPerformance.getPerformance(rec.id);
    
    if (!perfRecord && rec.status === 'ACTIVE') {
      // New recommendation - record it
      // Calculate entry odds based on direction
      // For UP: entry odds = market odds for UP (pmUp)
      // For DOWN: entry odds = market odds for DOWN (1 - pmUp)
      let entryOdds;
      if (rec.entryOdds !== undefined) {
        entryOdds = rec.entryOdds;
      } else {
        // Estimate: if direction is UP, use current UP odds; if DOWN, use current DOWN odds
        entryOdds = rec.direction === 'UP' ? currentOdds : (1 - currentOdds);
      }
      perfRecord = recommendationPerformance.recordRecommendation(
        { ...rec, marketId },
        entryOdds,
        1.0 // $1 hypothetical bet
      );
    }
    
    // Update performance with current odds
    if (perfRecord && rec.status === 'ACTIVE') {
      // For UP position: use current market odds for UP (pmUp)
      // For DOWN position: use current market odds for DOWN (1 - pmUp)
      const currentOddsForPosition = rec.direction === 'UP' ? currentOdds : (1 - currentOdds);
      recommendationPerformance.updatePerformance(rec.id, currentOddsForPosition, prediction.currentPrice);
      perfRecord = recommendationPerformance.getPerformance(rec.id);
    }
    
    // If exiting, mark as exited in performance tracker
    if (evaluation.shouldExit && perfRecord) {
      const exitOddsForPosition = rec.direction === 'UP' ? currentOdds : (1 - currentOdds);
      recommendationPerformance.exitRecommendation(rec.id, exitOddsForPosition, evaluation.reason);
      perfRecord = recommendationPerformance.getPerformance(rec.id);
      
      // Log exit
      if (perfRecord) {
        recommendationLogger.logRecommendation(
          rec,
          perfRecord,
          {
            marketId: options.marketId,
            marketSlug: options.marketSlug,
            marketTimeframe: options.marketTimeframe,
            currentPrice: prediction.currentPrice || options.currentPrice,
            strikePrice: prediction.strikePrice || options.strikePrice,
            timeRemainingMs: options.timeRemainingMs,
            marketDurationMs: options.marketDurationMs,
            modelPUp: prediction.pUp,
            marketPmUp: marketOdds,
            fairValueUp: edge.fairValue?.fairValueUp,
            mispricingUp: edge.mispricing?.mispricingUp,
            mispricingDown: edge.mispricing?.mispricingDown,
            edgeUp: edge.edgeUp,
            edgeDown: edge.edgeDown,
            marketCertainty: edge.marketCertainty?.certainty,
            orderbookConsolidation: edge.orderbookConsolidation?.strength,
            volatility: edge.fairValue?.components?.volatility,
            pricePositionFactor: edge.fairValue?.components?.pricePositionFactor,
            timeFactor: edge.fairValue?.components?.timeFactor,
            consolidationFactor: edge.fairValue?.components?.consolidationFactor
          }
        );
      }
    }
    
    if (perfRecord) {
      performanceRecords.push(perfRecord);
    }
  }

  // Format existing recommendations with performance data
  const existingRecommendationsText = existingEvaluations.map((eval, idx) => {
    const perf = performanceRecords.find(p => p.recommendationId === eval.recommendation.id);
    const baseText = formatRecommendationText(eval);
    if (perf) {
      return `${baseText} | ${recommendationPerformance.formatPerformance(perf)}`;
    }
    return baseText;
  });

  // STEP 2: Check if we can/should add new recommendations
  const minEdge = getThreshold('minEdge') || 0.05;
  const newRecommendations = [];
  const newRecommendationsText = [];

  // Only suggest new if mispricing is detected and significant
  if (edge.mispricing && edge.mispricing.isMispriced && edge.mispricing.direction) {
    const mispricingValue = edge.mispricing.direction === 'UP' ? edge.mispricing.mispricingUp : edge.mispricing.mispricingDown;
    
    if (Math.abs(mispricingValue) >= minEdge && edge.action !== 'NO_TRADE') {
      const canAdd = marketId ? recommendationTracker.canAddRecommendation(marketId, edge.mispricing.direction) : { canAdd: true };
      
      if (canAdd.canAdd) {
        const entryPrice = prediction.currentPrice || options.currentPrice || 0;
        // Use mispricing reason (more accurate than old edge reason)
        const reason = edge.mispricing.reason || edge.reason || `Mispricing ${(mispricingValue * 100).toFixed(1)}% - Market undervalues ${edge.mispricing.direction}`;
        const newRec = recommendationTracker.addRecommendation(marketId, edge.mispricing.direction, entryPrice, reason);
        
        // Record performance tracking for new recommendation
        // Entry odds: For UP = marketOdds (pmUp), For DOWN = 1 - marketOdds (pmDown)
        const entryOdds = edge.mispricing.direction === 'UP' ? marketOdds : (1 - marketOdds);
        const perfRecord = recommendationPerformance.recordRecommendation(
          { ...newRec, marketId },
          entryOdds,
          1.0 // $1 hypothetical bet
        );
        
        // Log new recommendation
        recommendationLogger.logRecommendation(
          { ...newRec, marketId },
          perfRecord,
          {
            marketId: options.marketId,
            marketSlug: options.marketSlug,
            marketTimeframe: options.marketTimeframe,
            currentPrice: prediction.currentPrice || options.currentPrice,
            strikePrice: prediction.strikePrice || options.strikePrice,
            timeRemainingMs: options.timeRemainingMs,
            marketDurationMs: options.marketDurationMs,
            modelPUp: prediction.pUp,
            marketPmUp: marketOdds,
            fairValueUp: edge.fairValue?.fairValueUp,
            mispricingUp: edge.mispricing?.mispricingUp,
            mispricingDown: edge.mispricing?.mispricingDown,
            edgeUp: edge.edgeUp,
            edgeDown: edge.edgeDown,
            marketCertainty: edge.marketCertainty?.certainty,
            orderbookConsolidation: edge.orderbookConsolidation?.strength,
            volatility: edge.fairValue?.components?.volatility,
            pricePositionFactor: edge.fairValue?.components?.pricePositionFactor,
            timeFactor: edge.fairValue?.components?.timeFactor,
            consolidationFactor: edge.fairValue?.components?.consolidationFactor
          }
        );
        
        newRecommendations.push(newRec);
        const perfText = recommendationPerformance.formatPerformance(perfRecord);
        newRecommendationsText.push(`${formatNewRecommendationText(newRec, mispricingValue)} | ${perfText}`);
      }
    }
  }

  // STEP 3: Generate human-readable summary
  let summaryText = '';
  
  if (existingEvaluations.length === 0 && newRecommendations.length === 0) {
    summaryText = 'No active positions. No new recommendations at this time.';
    if (edge.mispricing && !edge.mispricing.isMispriced) {
      summaryText += ` ${edge.mispricing.reason}`;
    } else if (edge.action === 'NO_TRADE') {
      summaryText += ` ${edge.reason}`;
    } else if (edge.mispricing && Math.abs(edge.mispricing.mispricingUp) < minEdge && Math.abs(edge.mispricing.mispricingDown) < minEdge) {
      summaryText += ` Mispricing too small (< ${(minEdge * 100).toFixed(0)}%).`;
    }
  } else {
    const parts = [];
    
    if (existingEvaluations.length > 0) {
      parts.push(`\n📊 EXISTING POSITIONS (${existingEvaluations.length}):`);
      existingEvaluations.forEach((eval, idx) => {
        const perf = performanceRecords.find(p => p.recommendationId === eval.recommendation.id);
        if (perf) {
          // Show performance data with action
          parts.push(`  ${idx + 1}. ${recommendationPerformance.formatPerformance(perf)}`);
          parts.push(`     Action: ${eval.action} - ${eval.reason}`);
        } else {
          // Fallback to basic format
          parts.push(`  ${idx + 1}. ${formatRecommendationText(eval)}`);
        }
      });
    }
    
    if (newRecommendations.length > 0) {
      parts.push(`\n✨ NEW RECOMMENDATIONS (${newRecommendations.length}):`);
      newRecommendations.forEach((rec, idx) => {
        const edgeValue = rec.direction === 'UP' ? edge.edgeUp : edge.edgeDown;
        parts.push(`  ${idx + 1}. ${formatNewRecommendationText(rec, edgeValue)}`);
      });
    }
    
    summaryText = parts.join('\n');
  }

  // Add performance summary for this market
  if (marketId && performanceRecords.length > 0) {
    const summary = recommendationPerformance.getMarketSummary(marketId);
    summaryText += `\n\n💰 PERFORMANCE TRACKING (${summary.totalRecommendations} total, ${summary.activeRecommendations} active):`;
    
    if (summary.activeRecommendations > 0) {
      summaryText += `\n   Active P&L: ${summary.activePnL >= 0 ? '🟢' : '🔴'} $${summary.activePnL.toFixed(3)} (${summary.activePnL >= 0 ? '+' : ''}${((summary.activePnL / summary.activeRecommendations) * 100).toFixed(1)}% avg)`;
    }
    
    if (summary.exitedRecommendations > 0) {
      summaryText += `\n   Exited P&L: ${summary.exitedPnL >= 0 ? '🟢' : '🔴'} $${summary.exitedPnL.toFixed(3)} (${summary.exitedPnL >= 0 ? '+' : ''}${((summary.exitedPnL / summary.exitedRecommendations) * 100).toFixed(1)}% avg)`;
      summaryText += `\n   Win Rate: ${summary.winRate.toFixed(1)}% (${summary.winningTrades}W / ${summary.losingTrades}L)`;
    }
    
    summaryText += `\n   Total P&L: ${summary.totalPnL >= 0 ? '🟢' : '🔴'} $${summary.totalPnL.toFixed(3)}`;
  }

  // Add fair value information
  if (edge.fairValue) {
    summaryText += `\n\n📊 FAIR VALUE ANALYSIS:`;
    summaryText += `\n   Fair Value: ${(edge.fairValue.fairValueUp * 100).toFixed(1)}% UP vs Market: ${(edge.pmUp * 100).toFixed(1)}% UP`;
    summaryText += `\n   ${edge.fairValue.reason}`;
    if (edge.mispricing && edge.mispricing.isMispriced) {
      summaryText += `\n   ✅ ${edge.mispricing.reason}`;
    }
  }
  
  // Add market certainty warning if high
  if (edge.marketCertainty && edge.marketCertainty.certainty > 0.8) {
    summaryText += `\n\n⚠️  MARKET CERTAINTY: ${(edge.marketCertainty.certainty * 100).toFixed(0)}% - ${edge.marketCertainty.winningDirection || 'UNKNOWN'} winning`;
    summaryText += `\n   ${edge.marketCertainty.reason}`;
    if (edge.marketCertainty.blocked) {
      summaryText += `\n   🚫 ${edge.marketCertainty.blockReason}`;
    } else if (edge.marketCertainty.penaltyReason) {
      summaryText += `\n   ⚠️  ${edge.marketCertainty.penaltyReason}`;
    }
  }

  return {
    // Structured data
    existingRecommendations: existingEvaluations,
    newRecommendations: newRecommendations,
    performanceRecords: performanceRecords,
    performanceSummary: marketId ? recommendationPerformance.getMarketSummary(marketId) : null,
    
    // Human-readable text
    text: summaryText,
    existingRecommendationsText,
    newRecommendationsText,
    
    // Original data
    prediction,
    edge,
    marketOdds,
    timestamp: Date.now()
  };
}

/**
 * Generate signal from edge (legacy function for backward compatibility)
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

module.exports = {
  generateSignal,
  processEdge
};
