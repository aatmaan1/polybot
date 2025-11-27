/**
 * MODULE 4: Risk management
 * Manages max positions, daily PnL, cooldowns, slippage limits
 */

const { getThreshold } = require('../utils/config');
const { secondsSince } = require('../utils/time');

class RiskManager {
  constructor() {
    this.positions = [];
    this.dailyPnL = 0;
    this.lastTradeTime = 0;
    this.dailyTradeCount = 0;
    this.maxDailyTrades = 100;
  }

  /**
   * Check if we can place a new trade
   */
  canTrade() {
    // Check cooldown
    const cooldownSeconds = getThreshold('cooldownSeconds') || 60;
    const secondsSinceLastTrade = secondsSince(this.lastTradeTime);
    
    if (secondsSinceLastTrade < cooldownSeconds) {
      return {
        allowed: false,
        reason: `Cooldown active: ${cooldownSeconds - secondsSinceLastTrade} seconds remaining`
      };
    }

    // Check max positions
    const maxPositions = getThreshold('maxPositions') || 5;
    if (this.positions.length >= maxPositions) {
      return {
        allowed: false,
        reason: `Max positions reached: ${this.positions.length}/${maxPositions}`
      };
    }

    // Check daily trade limit
    if (this.dailyTradeCount >= this.maxDailyTrades) {
      return {
        allowed: false,
        reason: `Daily trade limit reached: ${this.dailyTradeCount}/${this.maxDailyTrades}`
      };
    }

    // Check daily PnL limit
    const maxDailyLoss = getThreshold('maxDailyLoss') || -1000;
    if (this.dailyPnL < maxDailyLoss) {
      return {
        allowed: false,
        reason: `Daily loss limit reached: ${this.dailyPnL}`
      };
    }

    return { allowed: true };
  }

  /**
   * Calculate position size based on risk
   */
  calculatePositionSize(edge, maxSize = null) {
    const maxPositionSize = maxSize || getThreshold('maxPositionSize') || 100;
    
    // Scale position size based on edge strength
    // Higher edge = larger position (up to max)
    const edgeStrength = Math.abs(edge);
    const baseSize = maxPositionSize * 0.5; // Start with 50% of max
    const scaledSize = baseSize + (baseSize * edgeStrength * 2); // Scale up to max
    
    return Math.min(scaledSize, maxPositionSize);
  }

  /**
   * Check slippage limit
   */
  checkSlippage(expectedPrice, actualPrice, maxSlippagePercent = 1.0) {
    const slippage = Math.abs((actualPrice - expectedPrice) / expectedPrice) * 100;
    
    if (slippage > maxSlippagePercent) {
      return {
        allowed: false,
        slippage,
        reason: `Slippage too high: ${slippage.toFixed(2)}% > ${maxSlippagePercent}%`
      };
    }

    return {
      allowed: true,
      slippage
    };
  }

  /**
   * Record a new position
   */
  addPosition(position) {
    this.positions.push({
      ...position,
      timestamp: Date.now()
    });
    this.lastTradeTime = Date.now();
    this.dailyTradeCount++;
  }

  /**
   * Update position PnL
   */
  updatePositionPnL(positionId, pnl) {
    const position = this.positions.find(p => p.id === positionId);
    if (position) {
      position.pnl = pnl;
      position.updatedAt = Date.now();
    }
  }

  /**
   * Close a position
   */
  closePosition(positionId, pnl) {
    const index = this.positions.findIndex(p => p.id === positionId);
    if (index >= 0) {
      const position = this.positions[index];
      this.dailyPnL += pnl;
      this.positions.splice(index, 1);
      return position;
    }
    return null;
  }

  /**
   * Get current positions
   */
  getPositions() {
    return this.positions;
  }

  /**
   * Get daily PnL
   */
  getDailyPnL() {
    return this.dailyPnL;
  }

  /**
   * Reset daily stats (call at start of new day)
   */
  resetDaily() {
    this.dailyPnL = 0;
    this.dailyTradeCount = 0;
  }
}

module.exports = new RiskManager();

