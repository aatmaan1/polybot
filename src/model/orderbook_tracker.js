/**
 * MODULE 2: Orderbook Depth Tracker
 * Tracks orderbook depth changes over time to detect bid consolidation
 * As time approaches market end, one side's bids consolidate - key indicator of winner
 */

class OrderbookTracker {
  constructor() {
    // Track depth history for UP and DOWN tokens
    this.depthHistory = {
      up: [],
      down: []
    };
    
    // Track consolidation trends
    this.consolidationTrend = {
      up: 0,    // Positive = consolidating (getting stronger)
      down: 0   // Positive = consolidating (getting stronger)
    };
    
    // Market-specific tracking
    this.marketId = null;
    this.maxHistorySize = 10; // Keep last 10 depth readings
    
    // Configuration
    this.consolidationThreshold = 0.15; // 15% increase = consolidation
    this.strongConsolidationThreshold = 0.30; // 30% = strong consolidation
  }

  /**
   * Initialize tracker for a new market
   */
  initialize(marketId) {
    if (this.marketId && this.marketId !== marketId) {
      this.reset();
    }
    this.marketId = marketId;
  }

  /**
   * Reset tracker
   */
  reset() {
    this.depthHistory = { up: [], down: [] };
    this.consolidationTrend = { up: 0, down: 0 };
    this.marketId = null;
  }

  /**
   * Calculate orderbook depth for a token
   * @param {object} orderbook - Orderbook data
   * @returns {number} Depth score (USD value)
   */
  calculateDepth(orderbook) {
    if (!orderbook || !orderbook.bids || !orderbook.asks) {
      return 0;
    }

    // Calculate total liquidity in top 5 levels (bids + asks)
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
        return;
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
        return;
      }
      totalDepth += parseFloat(price) * parseFloat(size);
    });

    return totalDepth;
  }

  /**
   * Update depth tracking for UP or DOWN token
   * @param {string} direction - 'UP' or 'DOWN'
   * @param {object} orderbook - Orderbook data
   */
  update(direction, orderbook) {
    const depth = this.calculateDepth(orderbook);
    const dir = direction.toUpperCase();
    
    if (dir !== 'UP' && dir !== 'DOWN') {
      return;
    }

    // Add to history
    this.depthHistory[dir.toLowerCase()].push({
      depth,
      timestamp: Date.now()
    });

    // Keep only recent history
    if (this.depthHistory[dir.toLowerCase()].length > this.maxHistorySize) {
      this.depthHistory[dir.toLowerCase()].shift();
    }

    // Calculate consolidation trend
    this.calculateConsolidationTrend(dir.toLowerCase());
  }

  /**
   * Calculate consolidation trend for a direction
   * Positive trend = consolidating (getting stronger)
   * @param {string} direction - 'up' or 'down'
   */
  calculateConsolidationTrend(direction) {
    const history = this.depthHistory[direction];
    
    if (history.length < 3) {
      this.consolidationTrend[direction] = 0;
      return;
    }

    // Compare recent depth to earlier depth
    const recent = history.slice(-3); // Last 3 readings
    const earlier = history.slice(0, 3); // First 3 readings

    const recentAvg = recent.reduce((sum, h) => sum + h.depth, 0) / recent.length;
    const earlierAvg = earlier.reduce((sum, h) => sum + h.depth, 0) / earlier.length;

    if (earlierAvg === 0) {
      this.consolidationTrend[direction] = recentAvg > 0 ? 1 : 0;
      return;
    }

    // Calculate percentage change
    const change = (recentAvg - earlierAvg) / earlierAvg;
    this.consolidationTrend[direction] = change;
  }

  /**
   * Get consolidation signal
   * @param {number} timeRemainingPercent - Time remaining as percentage (0-1)
   * @returns {object} Consolidation analysis
   */
  getConsolidationSignal(timeRemainingPercent = 1.0) {
    const upTrend = this.consolidationTrend.up;
    const downTrend = this.consolidationTrend.down;
    
    // Get current depths
    const upHistory = this.depthHistory.up;
    const downHistory = this.depthHistory.down;
    
    const upDepth = upHistory.length > 0 ? upHistory[upHistory.length - 1].depth : 0;
    const downDepth = downHistory.length > 0 ? downHistory[downHistory.length - 1].depth : 0;
    
    // Determine which side is consolidating
    const upConsolidating = upTrend >= this.consolidationThreshold;
    const downConsolidating = downTrend >= this.consolidationThreshold;
    
    const upStrongConsolidation = upTrend >= this.strongConsolidationThreshold;
    const downStrongConsolidation = downTrend >= this.strongConsolidationThreshold;
    
    // Calculate relative strength
    const totalDepth = upDepth + downDepth;
    const upPercent = totalDepth > 0 ? upDepth / totalDepth : 0.5;
    const downPercent = totalDepth > 0 ? downDepth / totalDepth : 0.5;
    
    // As time runs out, consolidation becomes more important
    const timeWeight = 1 - timeRemainingPercent; // 0 at start, 1 at end
    const consolidationWeight = Math.pow(timeWeight, 2); // Exponential weighting near end
    
    // Determine signal
    let signal = 'NEUTRAL';
    let strength = 0;
    let reason = '';
    
    // Strong consolidation on one side
    if (upStrongConsolidation && !downConsolidating) {
      signal = 'UP';
      strength = Math.min(1, upTrend * consolidationWeight);
      reason = `UP consolidating strongly (${(upTrend * 100).toFixed(1)}% increase)`;
    } else if (downStrongConsolidation && !upConsolidating) {
      signal = 'DOWN';
      strength = Math.min(1, downTrend * consolidationWeight);
      reason = `DOWN consolidating strongly (${(downTrend * 100).toFixed(1)}% increase)`;
    } 
    // Moderate consolidation
    else if (upConsolidating && !downConsolidating && upPercent > 0.55) {
      signal = 'UP';
      strength = Math.min(0.7, upTrend * consolidationWeight);
      reason = `UP consolidating (${(upTrend * 100).toFixed(1)}% increase, ${(upPercent * 100).toFixed(1)}% of depth)`;
    } else if (downConsolidating && !upConsolidating && downPercent > 0.55) {
      signal = 'DOWN';
      strength = Math.min(0.7, downTrend * consolidationWeight);
      reason = `DOWN consolidating (${(downTrend * 100).toFixed(1)}% increase, ${(downPercent * 100).toFixed(1)}% of depth)`;
    }
    // Relative depth dominance (especially near end)
    else if (timeRemainingPercent < 0.2) {
      // Near end, depth dominance matters more
      if (upPercent > 0.65) {
        signal = 'UP';
        strength = 0.5 * consolidationWeight;
        reason = `UP has ${(upPercent * 100).toFixed(1)}% of depth (near end)`;
      } else if (downPercent > 0.65) {
        signal = 'DOWN';
        strength = 0.5 * consolidationWeight;
        reason = `DOWN has ${(downPercent * 100).toFixed(1)}% of depth (near end)`;
      }
    }
    
    return {
      signal, // 'UP', 'DOWN', or 'NEUTRAL'
      strength, // 0-1, how strong the signal is
      reason,
      upTrend,
      downTrend,
      upDepth,
      downDepth,
      upPercent,
      downPercent,
      consolidationWeight,
      timeRemainingPercent
    };
  }

  /**
   * Check if we should exit a position based on orderbook consolidation
   * @param {string} currentPosition - 'UP' or 'DOWN'
   * @param {number} timeRemainingPercent - Time remaining as percentage
   * @returns {object} Exit recommendation
   */
  shouldExitPosition(currentPosition, timeRemainingPercent = 1.0) {
    const consolidation = this.getConsolidationSignal(timeRemainingPercent);
    
    // If consolidation suggests opposite direction, consider exit
    if (currentPosition === 'UP' && consolidation.signal === 'DOWN' && consolidation.strength > 0.4) {
      return {
        shouldExit: true,
        reason: `Orderbook consolidating DOWN (${consolidation.reason}) - consider exiting UP position`,
        strength: consolidation.strength
      };
    } else if (currentPosition === 'DOWN' && consolidation.signal === 'UP' && consolidation.strength > 0.4) {
      return {
        shouldExit: true,
        reason: `Orderbook consolidating UP (${consolidation.reason}) - consider exiting DOWN position`,
        strength: consolidation.strength
      };
    }
    
    return {
      shouldExit: false,
      reason: `Orderbook supports current ${currentPosition} position`,
      strength: 0
    };
  }

  /**
   * Get current state
   */
  getState() {
    return {
      consolidationTrend: { ...this.consolidationTrend },
      depthHistory: {
        up: this.depthHistory.up.length,
        down: this.depthHistory.down.length
      },
      currentDepths: {
        up: this.depthHistory.up.length > 0 ? this.depthHistory.up[this.depthHistory.up.length - 1].depth : 0,
        down: this.depthHistory.down.length > 0 ? this.depthHistory.down[this.depthHistory.down.length - 1].depth : 0
      }
    };
  }
}

// Create singleton instance
const orderbookTracker = new OrderbookTracker();

module.exports = orderbookTracker;

