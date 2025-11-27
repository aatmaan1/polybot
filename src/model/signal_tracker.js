/**
 * MODULE 2: Signal Tracker
 * Maintains a cumulative signal position that moves gradually between UP and DOWN
 * Adds momentum and time decay factors for more stable decisions
 */

class SignalTracker {
  constructor() {
    // Position: -1 (fully DOWN) to +1 (fully UP), 0 = neutral
    this.position = 0;
    
    // Momentum: how fast position is moving (-1 to +1)
    this.momentum = 0;
    
    // History of recent positions for smoothing
    this.positionHistory = [];
    this.maxHistorySize = 10;
    
    // Market-specific tracking
    this.marketId = null;
    this.startTime = null;
    this.endTime = null;
    
    // Configuration
    this.momentumDecay = 0.9; // Momentum decays by 10% each iteration
    this.positionSmoothing = 0.7; // How much to smooth position changes (0-1)
    this.minMoveThreshold = 0.02; // Minimum edge to move position
  }

  /**
   * Initialize tracker for a new market
   * @param {string} marketId - Market ID
   * @param {Date|number} startTime - Market start time
   * @param {Date|number} endTime - Market end time
   */
  initialize(marketId, startTime, endTime) {
    // Reset if switching markets
    if (this.marketId && this.marketId !== marketId) {
      this.reset();
    }
    
    this.marketId = marketId;
    this.startTime = startTime instanceof Date ? startTime.getTime() : startTime;
    this.endTime = endTime instanceof Date ? endTime.getTime() : endTime;
  }

  /**
   * Reset tracker (when market expires or switching markets)
   */
  reset() {
    this.position = 0;
    this.momentum = 0;
    this.positionHistory = [];
    this.marketId = null;
    this.startTime = null;
    this.endTime = null;
  }

  /**
   * Calculate time-based momentum boost
   * As market approaches end, current position becomes more favorable
   * @returns {number} Time boost factor (0-1)
   */
  getTimeBoost() {
    if (!this.endTime) return 0;
    
    const now = Date.now();
    const totalDuration = this.endTime - this.startTime;
    const timeRemaining = this.endTime - now;
    
    if (timeRemaining <= 0) return 1; // Market expired, full boost
    
    const timeRemainingPercent = timeRemaining / totalDuration;
    
    // More boost as time runs out
    // 100% time remaining = 0% boost
    // 0% time remaining = 100% boost
    const boost = 1 - timeRemainingPercent;
    
    // Scale boost: starts at 0, increases exponentially as time runs out
    // Use exponential curve: boost^2 for stronger effect near end
    return Math.pow(boost, 1.5);
  }

  /**
   * Update position based on new edge signal
   * @param {number} edgeUp - Edge for UP direction (-1 to +1)
   * @param {number} edgeDown - Edge for DOWN direction (-1 to +1)
   * @param {number} timeRemainingMs - Time remaining in milliseconds
   * @returns {object} Updated signal state
   */
  update(edgeUp, edgeDown, timeRemainingMs = null) {
    // Calculate net edge (UP positive, DOWN negative)
    const netEdge = edgeUp - edgeDown;
    
    // Only move if edge exceeds threshold
    if (Math.abs(netEdge) < this.minMoveThreshold) {
      // Still apply momentum decay
      this.momentum *= this.momentumDecay;
    } else {
      // Update momentum based on net edge
      // Stronger edge = faster momentum change
      const momentumChange = netEdge * 0.3; // Scale momentum changes
      this.momentum = this.momentum * this.momentumDecay + momentumChange;
      
      // Clamp momentum
      this.momentum = Math.max(-1, Math.min(1, this.momentum));
    }
    
    // Update position: move based on momentum and current edge
    // Position moves gradually, not instantly
    const targetPosition = netEdge; // Target is the net edge
    const positionChange = (targetPosition - this.position) * (1 - this.positionSmoothing);
    this.position += positionChange;
    
    // Apply momentum to position
    this.position += this.momentum * 0.1; // Momentum adds gradual drift
    
    // Clamp position
    this.position = Math.max(-1, Math.min(1, this.position));
    
    // Add to history
    this.positionHistory.push(this.position);
    if (this.positionHistory.length > this.maxHistorySize) {
      this.positionHistory.shift();
    }
    
    // Calculate time boost
    const timeBoost = this.getTimeBoost();
    
    // Calculate adjusted position (with time boost)
    // If position is positive (UP), boost makes it more positive
    // If position is negative (DOWN), boost makes it more negative
    const adjustedPosition = this.position * (1 + timeBoost * 0.3); // Up to 30% boost
    const clampedAdjustedPosition = Math.max(-1, Math.min(1, adjustedPosition));
    
    // Determine action based on adjusted position
    let action = 'NO_TRADE';
    let reason = '';
    
    // Use thresholds for action
    const buyUpThreshold = 0.3; // Position > 0.3 = BUY_UP
    const buyDownThreshold = -0.3; // Position < -0.3 = BUY_DOWN
    
    if (clampedAdjustedPosition > buyUpThreshold) {
      action = 'BUY_UP';
      const confidence = Math.min(1, (clampedAdjustedPosition - buyUpThreshold) / (1 - buyUpThreshold));
      reason = `Cumulative signal UP (${(clampedAdjustedPosition * 100).toFixed(1)}%, confidence: ${(confidence * 100).toFixed(0)}%)`;
      if (timeBoost > 0.5) reason += ` | Time boost: ${(timeBoost * 100).toFixed(0)}%`;
      if (this.momentum > 0.1) reason += ` | Momentum: +${(this.momentum * 100).toFixed(1)}%`;
    } else if (clampedAdjustedPosition < buyDownThreshold) {
      action = 'BUY_DOWN';
      const confidence = Math.min(1, Math.abs((clampedAdjustedPosition - buyDownThreshold) / (-1 - buyDownThreshold)));
      reason = `Cumulative signal DOWN (${(clampedAdjustedPosition * 100).toFixed(1)}%, confidence: ${(confidence * 100).toFixed(0)}%)`;
      if (timeBoost > 0.5) reason += ` | Time boost: ${(timeBoost * 100).toFixed(0)}%`;
      if (this.momentum < -0.1) reason += ` | Momentum: ${(this.momentum * 100).toFixed(1)}%`;
    } else {
      action = 'NO_TRADE';
      reason = `Neutral position (${(clampedAdjustedPosition * 100).toFixed(1)}%) - waiting for stronger signal`;
      if (Math.abs(this.momentum) > 0.1) {
        reason += ` | Momentum: ${this.momentum > 0 ? '+' : ''}${(this.momentum * 100).toFixed(1)}%`;
      }
    }
    
    return {
      position: this.position,
      adjustedPosition: clampedAdjustedPosition,
      momentum: this.momentum,
      timeBoost,
      action,
      reason,
      netEdge,
      edgeUp,
      edgeDown,
      history: [...this.positionHistory]
    };
  }

  /**
   * Get current signal state without updating
   */
  getState() {
    return {
      position: this.position,
      momentum: this.momentum,
      timeBoost: this.getTimeBoost(),
      history: [...this.positionHistory]
    };
  }

  /**
   * Generate bar chart visualization
   * @param {number} width - Width of bar chart
   * @returns {string} Bar chart string
   */
  getBarChart(width = 50) {
    const state = this.getState();
    const position = state.position; // -1 to +1
    
    // Map position to bar: -1 = all left (DOWN), +1 = all right (UP)
    const center = width / 2;
    const offset = (position * center);
    const barPosition = Math.round(center + offset);
    
    // Create bar
    let bar = '';
    for (let i = 0; i < width; i++) {
      if (i === Math.round(center)) {
        bar += '│'; // Center marker
      } else if (i === barPosition) {
        bar += '●'; // Current position
      } else if (i < barPosition && position > 0) {
        bar += '█'; // UP side filled
      } else if (i > barPosition && position < 0) {
        bar += '█'; // DOWN side filled
      } else {
        bar += '░'; // Empty
      }
    }
    
    return bar;
  }
}

// Create singleton instance
const signalTracker = new SignalTracker();

module.exports = signalTracker;

