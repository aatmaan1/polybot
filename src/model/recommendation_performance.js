/**
 * MODULE 2: Recommendation Performance Tracker
 * Tracks hypothetical P&L for each recommended position
 * Shows what would have happened if we took each recommendation with $1
 */

class RecommendationPerformanceTracker {
  constructor() {
    // Track performance by recommendation ID
    // { recommendationId: { recommendation, entryPrice, entryOdds, currentPrice, currentOdds, pnl, pnlPercent, status } }
    this.performance = {};
    
    // Track by market ID for easy lookup
    this.performanceByMarket = {};
  }

  /**
   * Initialize tracker for a market
   * @param {string} marketId - Market condition ID
   */
  initialize(marketId) {
    if (!this.performanceByMarket[marketId]) {
      this.performanceByMarket[marketId] = [];
    }
  }

  /**
   * Reset tracker (when market expires or switching markets)
   * @param {string} marketId - Market condition ID
   */
  reset(marketId) {
    if (marketId) {
      // Mark all recommendations for this market as expired
      const marketRecommendations = this.performanceByMarket[marketId] || [];
      marketRecommendations.forEach(recId => {
        if (this.performance[recId]) {
          this.performance[recId].status = 'EXPIRED';
          this.performance[recId].finalPnL = this.performance[recId].pnl;
          this.performance[recId].finalPnLPercent = this.performance[recId].pnLPercent;
        }
      });
      delete this.performanceByMarket[marketId];
    } else {
      this.performance = {};
      this.performanceByMarket = {};
    }
  }

  /**
   * Record a new recommendation
   * @param {object} recommendation - Recommendation object from recommendation_tracker
   * @param {number} entryOdds - Market odds when recommended (0-1)
   * @param {number} betSizeUSD - Hypothetical bet size (default $1)
   * @returns {object} Performance record
   */
  recordRecommendation(recommendation, entryOdds, betSizeUSD = 1.0) {
    const recId = recommendation.id;
    
    // Calculate entry price (odds when recommended)
    const entryPrice = entryOdds;
    
    // Calculate position size: shares = USD / price
    const positionSize = betSizeUSD / entryPrice;
    
    const performanceRecord = {
      recommendationId: recId,
      marketId: recommendation.marketId || null,
      direction: recommendation.direction,
      entryTimestamp: recommendation.timestamp,
      entryPrice: entryPrice, // Odds when entered
      entryOdds: entryOdds,
      betSizeUSD: betSizeUSD,
      positionSize: positionSize,
      currentPrice: entryPrice, // Start with entry price
      currentOdds: entryOdds,
      pnl: 0, // Start at 0
      pnlPercent: 0, // Start at 0%
      maxPnL: 0, // Track maximum P&L reached
      maxPnLPercent: 0,
      minPnL: 0, // Track minimum P&L reached
      minPnLPercent: 0,
      status: 'ACTIVE',
      recommendation: recommendation
    };
    
    this.performance[recId] = performanceRecord;
    
    // Track by market
    const marketId = recommendation.marketId || 'unknown';
    this.initialize(marketId);
    this.performanceByMarket[marketId].push(recId);
    
    return performanceRecord;
  }

  /**
   * Update performance for a recommendation
   * @param {number} recommendationId - Recommendation ID
   * @param {number} currentOdds - Current market odds (0-1)
   * @param {number} currentPrice - Current BTC price (optional, for reference)
   * @returns {object} Updated performance record
   */
  updatePerformance(recommendationId, currentOdds, currentPrice = null) {
    if (!this.performance[recommendationId]) {
      return null;
    }

    const record = this.performance[recommendationId];
    
    // Update current odds
    record.currentOdds = currentOdds;
    record.currentPrice = currentOdds; // Use odds as price for calculation
    if (currentPrice !== null) {
      record.currentBTCPrice = currentPrice; // Store BTC price for reference
    }
    
    // Calculate current value
    // For UP position: value = shares * current_odds
    // For DOWN position: value = shares * (1 - current_odds)
    const currentValue = record.direction === 'UP'
      ? record.positionSize * currentOdds
      : record.positionSize * (1 - currentOdds);
    
    // Calculate P&L
    const initialValue = record.betSizeUSD; // Started with $1
    record.pnl = currentValue - initialValue;
    record.pnlPercent = ((currentValue - initialValue) / initialValue) * 100;
    
    // Track max/min P&L
    if (record.pnl > record.maxPnL) {
      record.maxPnL = record.pnl;
      record.maxPnLPercent = record.pnlPercent;
    }
    if (record.pnl < record.minPnL) {
      record.minPnL = record.pnl;
      record.minPnLPercent = record.pnlPercent;
    }
    
    // Update last update time
    record.lastUpdateTimestamp = Date.now();
    
    return record;
  }

  /**
   * Mark recommendation as exited
   * @param {number} recommendationId - Recommendation ID
   * @param {number} exitOdds - Odds when exited (0-1)
   * @param {string} reason - Exit reason
   * @returns {object} Final performance record
   */
  exitRecommendation(recommendationId, exitOdds, reason) {
    if (!this.performance[recommendationId]) {
      return null;
    }

    const record = this.performance[recommendationId];
    
    // Final update
    this.updatePerformance(recommendationId, exitOdds);
    
    record.status = 'EXITED';
    record.exitTimestamp = Date.now();
    record.exitOdds = exitOdds;
    record.exitReason = reason;
    record.finalPnL = record.pnl;
    record.finalPnLPercent = record.pnlPercent;
    // Keep max/min P&L for analysis
    
    return record;
  }

  /**
   * Get performance for a recommendation
   * @param {number} recommendationId - Recommendation ID
   * @returns {object} Performance record
   */
  getPerformance(recommendationId) {
    return this.performance[recommendationId] || null;
  }

  /**
   * Get all active performances for a market
   * @param {string} marketId - Market condition ID
   * @returns {Array} Array of performance records
   */
  getMarketPerformances(marketId) {
    const recIds = this.performanceByMarket[marketId] || [];
    return recIds
      .map(id => this.performance[id])
      .filter(rec => rec && rec.status === 'ACTIVE')
      .sort((a, b) => a.entryTimestamp - b.entryTimestamp);
  }

  /**
   * Get all performances (active and exited) for a market
   * @param {string} marketId - Market condition ID
   * @returns {Array} Array of performance records
   */
  getAllMarketPerformances(marketId) {
    const recIds = this.performanceByMarket[marketId] || [];
    return recIds
      .map(id => this.performance[id])
      .filter(rec => rec !== null && rec !== undefined)
      .sort((a, b) => a.entryTimestamp - b.entryTimestamp);
  }

  /**
   * Get summary statistics for a market
   * @param {string} marketId - Market condition ID
   * @returns {object} Summary statistics
   */
  getMarketSummary(marketId) {
    const allPerformances = this.getAllMarketPerformances(marketId);
    const activePerformances = allPerformances.filter(p => p.status === 'ACTIVE');
    const exitedPerformances = allPerformances.filter(p => p.status === 'EXITED');
    
    const totalPnL = allPerformances.reduce((sum, p) => sum + (p.finalPnL || p.pnl || 0), 0);
    const activePnL = activePerformances.reduce((sum, p) => sum + (p.pnl || 0), 0);
    const exitedPnL = exitedPerformances.reduce((sum, p) => sum + (p.finalPnL || 0), 0);
    
    const winningTrades = allPerformances.filter(p => (p.finalPnL || p.pnl || 0) > 0).length;
    const losingTrades = allPerformances.filter(p => (p.finalPnL || p.pnl || 0) < 0).length;
    
    return {
      totalRecommendations: allPerformances.length,
      activeRecommendations: activePerformances.length,
      exitedRecommendations: exitedPerformances.length,
      totalPnL: totalPnL,
      activePnL: activePnL,
      exitedPnL: exitedPnL,
      totalPnLPercent: allPerformances.length > 0 ? (totalPnL / allPerformances.length) * 100 : 0,
      winningTrades: winningTrades,
      losingTrades: losingTrades,
      winRate: allPerformances.length > 0 ? (winningTrades / allPerformances.length) * 100 : 0
    };
  }

  /**
   * Format performance record as human-readable text
   * @param {object} performance - Performance record
   * @returns {string} Formatted text
   */
  formatPerformance(performance) {
    if (!performance) return '';
    
    const ageSeconds = Math.floor((Date.now() - performance.entryTimestamp) / 1000);
    const ageMinutes = Math.floor(ageSeconds / 60);
    const ageDisplay = ageMinutes > 0 ? `${ageMinutes}m ${ageSeconds % 60}s` : `${ageSeconds}s`;
    
    const pnlSign = performance.pnl >= 0 ? '+' : '';
    const pnlColor = performance.pnl >= 0 ? '🟢' : '🔴';
    const pnlEmoji = performance.pnl >= 0 ? '📈' : '📉';
    
    // Calculate odds change
    const oddsChange = performance.currentOdds - performance.entryOdds;
    const oddsChangePercent = performance.entryOdds > 0 ? (oddsChange / performance.entryOdds) * 100 : 0;
    const oddsChangeSign = oddsChange >= 0 ? '+' : '';
    
    return `${pnlEmoji} Position #${performance.recommendationId} (${performance.direction}): ` +
           `Entry ${(performance.entryOdds * 100).toFixed(1)}% → Current ${(performance.currentOdds * 100).toFixed(1)}% ` +
           `(${oddsChangeSign}${oddsChangePercent.toFixed(1)}%) | ` +
           `P&L: ${pnlColor} ${pnlSign}$${performance.pnl.toFixed(3)} (${pnlSign}${performance.pnlPercent.toFixed(1)}%) | ` +
           `Held: ${ageDisplay}`;
  }
}

// Create singleton instance
const recommendationPerformance = new RecommendationPerformanceTracker();

module.exports = recommendationPerformance;

