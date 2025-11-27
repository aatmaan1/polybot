/**
 * MODULE 4: Position Tracker
 * Tracks open positions per market to enforce position limits
 */

class PositionTracker {
  constructor() {
    // Track positions by market: { marketId: { up: [], down: [] } }
    this.positionsByMarket = {};
  }

  /**
   * Get positions for a specific market
   * @param {string} marketId - Market condition ID
   * @returns {object} { up: [], down: [] }
   */
  getMarketPositions(marketId) {
    if (!this.positionsByMarket[marketId]) {
      this.positionsByMarket[marketId] = { up: [], down: [] };
    }
    return this.positionsByMarket[marketId];
  }

  /**
   * Count positions for a market by direction
   * @param {string} marketId - Market condition ID
   * @param {string} direction - 'UP' or 'DOWN'
   * @returns {number} Number of positions
   */
  countPositions(marketId, direction) {
    const positions = this.getMarketPositions(marketId);
    return positions[direction.toLowerCase()].length;
  }

  /**
   * Add a position
   * @param {string} marketId - Market condition ID
   * @param {string} direction - 'UP' or 'DOWN'
   * @param {object} position - Position data
   */
  addPosition(marketId, direction, position) {
    const positions = this.getMarketPositions(marketId);
    positions[direction.toLowerCase()].push({
      ...position,
      timestamp: Date.now()
    });
  }

  /**
   * Remove a position
   * @param {string} marketId - Market condition ID
   * @param {string} direction - 'UP' or 'DOWN'
   * @param {string} positionId - Position ID to remove
   */
  removePosition(marketId, direction, positionId) {
    const positions = this.getMarketPositions(marketId);
    const dir = direction.toLowerCase();
    const index = positions[dir].findIndex(p => p.id === positionId);
    if (index >= 0) {
      positions[dir].splice(index, 1);
    }
  }

  /**
   * Clear all positions for a market (when market expires)
   * @param {string} marketId - Market condition ID
   */
  clearMarket(marketId) {
    delete this.positionsByMarket[marketId];
  }

  /**
   * Check if we can add more positions
   * @param {string} marketId - Market condition ID
   * @param {string} direction - 'UP' or 'DOWN'
   * @param {number} maxPositions - Maximum allowed positions
   * @returns {object} { allowed: boolean, reason: string, currentCount: number }
   */
  canAddPosition(marketId, direction, maxPositions) {
    const currentCount = this.countPositions(marketId, direction);
    
    if (currentCount >= maxPositions) {
      return {
        allowed: false,
        reason: `Max positions reached: ${currentCount}/${maxPositions} ${direction} positions`,
        currentCount
      };
    }

    return {
      allowed: true,
      currentCount,
      remaining: maxPositions - currentCount
    };
  }

  /**
   * Get all positions for a market
   * @param {string} marketId - Market condition ID
   * @returns {object} All positions grouped by direction
   */
  getAllPositions(marketId) {
    return this.getMarketPositions(marketId);
  }
}

module.exports = new PositionTracker();

