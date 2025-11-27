/**
 * MODULE 4: Trading Bot
 * Executes trades based on signals, following trading rules
 */

const clob = require('../polymarket/clob');
const positionTracker = require('./position_tracker');
const tradingRules = require('./trading_rules');
const logger = require('./logger');

class TradingBot {
  constructor() {
    this.initialized = false;
  }

  /**
   * Initialize the trading bot
   */
  async initialize() {
    if (this.initialized) return;

    try {
      // Initialize CLOB client
      await clob.initialize();
      this.initialized = true;
      logger.info('Trading bot initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize trading bot', { error: error.message });
      throw error;
    }
  }

  /**
   * Execute a trade based on signal
   * @param {object} signal - Trading signal from Module 2
   * @param {object} market - Market data
   * @returns {Promise<object|null>} Order result or null if trade not executed
   */
  async executeTrade(signal, market) {
    if (!this.initialized) {
      await this.initialize();
    }

    // Validate signal
    if (!signal || !signal.action || signal.action === 'NO_TRADE' || signal.action === 'HOLD') {
      logger.info('No trade signal - skipping execution');
      return null;
    }

    const marketId = market.marketId || market.id || market.conditionId || market.condition_id;
    if (!marketId) {
      logger.error('Invalid market - missing marketId', { market });
      return null;
    }

    // Determine direction and token ID
    let direction, tokenId, tokenIndex;
    
    if (signal.action === 'BUY_UP') {
      direction = 'UP';
      // Use actual token ID if available, otherwise use index
      tokenId = market.upTokenId || market.clobTokenIds?.[market.upTokenIndex || 0];
      tokenIndex = market.upTokenIndex || 0;
    } else if (signal.action === 'BUY_DOWN') {
      direction = 'DOWN';
      tokenId = market.downTokenId || market.clobTokenIds?.[market.downTokenIndex || 1];
      tokenIndex = market.downTokenIndex || 1;
    } else {
      logger.warn('Unknown signal action', { action: signal.action });
      return null;
    }

    // Check position limits (Rule #2)
    const maxPositions = tradingRules.getMaxPositionsPerMarket();
    const canAdd = positionTracker.canAddPosition(marketId, direction, maxPositions);
    
    if (!canAdd.allowed) {
      logger.warn('Trade blocked - position limit reached', {
        marketId,
        direction,
        reason: canAdd.reason,
        currentCount: canAdd.currentCount,
        maxPositions
      });
      return null;
    }

    // Get current market prices
    const bestBidAsk = direction === 'UP' 
      ? (market.bestBidAskUp || market.bestBidAsk?.up)
      : (market.bestBidAskDown || market.bestBidAsk?.down);

    if (!bestBidAsk || bestBidAsk.ask === null || bestBidAsk.ask === undefined) {
      logger.warn('No market price available', { marketId, direction });
      return null;
    }

    // Calculate bet size (Rule #1)
    const betSizeUSD = tradingRules.getBetSize();
    const entryPrice = bestBidAsk.ask; // Buy at ask price
    
    // Calculate position size in shares
    // For Polymarket: shares = USD / price
    // But we need to account for the fact that price is 0-1 probability
    // Actual cost = shares * price, so shares = USD / price
    const positionSize = betSizeUSD / entryPrice;

    // Validate position size
    if (positionSize <= 0 || !isFinite(positionSize)) {
      logger.error('Invalid position size calculated', {
        betSizeUSD,
        entryPrice,
        positionSize
      });
      return null;
    }

    try {
      // Place buy order
      // CLOB API uses format: conditionId-tokenIndex for token_id
      const cleanConditionId = marketId.toString().replace(/^0x/i, '');
      const tokenIdForCLOB = `${cleanConditionId}-${tokenIndex}`;

      logger.info('Placing buy order', {
        marketId,
        direction,
        tokenIdForCLOB,
        positionSize: positionSize.toFixed(6),
        entryPrice: entryPrice.toFixed(6),
        betSizeUSD
      });

      const order = await clob.client.createOrder({
        token_id: tokenIdForCLOB,
        price: entryPrice.toString(),
        side: 'BUY',
        size: positionSize.toFixed(6),
        fee_rate_bps: 0 // Adjust based on your fee tier
      });

      if (!order) {
        logger.error('Order placement returned null');
        return null;
      }

      const orderId = order.order_id || order.id || order.hash;
      
      // Record position in tracker
      const position = {
        id: orderId,
        marketId,
        direction,
        tokenId: tokenIdForCLOB,
        entryPrice,
        positionSize,
        betSizeUSD,
        timestamp: Date.now(),
        signal: {
          action: signal.action,
          edge: signal.edge?.edgeUp || signal.edge?.edgeDown || signal.edge,
          reason: signal.reason
        }
      };

      positionTracker.addPosition(marketId, direction, position);

      logger.trade({
        orderId,
        action: signal.action,
        direction,
        marketId,
        positionSize: positionSize.toFixed(6),
        entryPrice: entryPrice.toFixed(6),
        betSizeUSD,
        reason: signal.reason
      });

      return {
        success: true,
        orderId,
        order,
        position
      };

    } catch (error) {
      logger.error('Error executing trade', {
        error: error.message,
        marketId,
        direction,
        signal: signal.action
      });
      throw error;
    }
  }

  /**
   * Close a position (sell)
   * @param {string} marketId - Market ID
   * @param {string} direction - 'UP' or 'DOWN'
   * @param {string} positionId - Position ID to close
   * @param {object} market - Current market data with prices
   * @returns {Promise<object|null>} Sell order result
   */
  async closePosition(marketId, direction, positionId, market) {
    if (!this.initialized) {
      await this.initialize();
    }

    // Get position from tracker
    const positions = positionTracker.getAllPositions(marketId);
    const positionList = positions[direction.toLowerCase()] || [];
    const position = positionList.find(p => p.id === positionId);

    if (!position) {
      logger.warn('Position not found', { marketId, direction, positionId });
      return null;
    }

    // Get current market price
    const bestBidAsk = direction === 'UP' 
      ? (market.bestBidAskUp || market.bestBidAsk?.up)
      : (market.bestBidAskDown || market.bestBidAsk?.down);

    if (!bestBidAsk || bestBidAsk.bid === null || bestBidAsk.bid === undefined) {
      logger.warn('No market price available for closing position', { marketId, direction });
      return null;
    }

    const exitPrice = bestBidAsk.bid; // Sell at bid price
    const positionSize = position.positionSize;

    try {
      // Determine token index
      const tokenIndex = direction === 'UP' 
        ? (market.upTokenIndex || 0)
        : (market.downTokenIndex || 1);

      const cleanConditionId = marketId.toString().replace(/^0x/i, '');
      const tokenIdForCLOB = `${cleanConditionId}-${tokenIndex}`;

      logger.info('Closing position', {
        marketId,
        direction,
        positionId,
        tokenIdForCLOB,
        positionSize: positionSize.toFixed(6),
        entryPrice: position.entryPrice.toFixed(6),
        exitPrice: exitPrice.toFixed(6)
      });

      const order = await clob.client.createOrder({
        token_id: tokenIdForCLOB,
        price: exitPrice.toString(),
        side: 'SELL',
        size: positionSize.toFixed(6),
        fee_rate_bps: 0
      });

      if (!order) {
        logger.error('Sell order placement returned null');
        return null;
      }

      const orderId = order.order_id || order.id || order.hash;

      // Remove position from tracker
      positionTracker.removePosition(marketId, direction, positionId);

      // Calculate PnL
      const pnl = (exitPrice - position.entryPrice) * positionSize;
      const pnlPercent = ((exitPrice - position.entryPrice) / position.entryPrice) * 100;

      logger.trade({
        orderId,
        action: 'SELL',
        direction,
        marketId,
        positionId,
        positionSize: positionSize.toFixed(6),
        entryPrice: position.entryPrice.toFixed(6),
        exitPrice: exitPrice.toFixed(6),
        pnl: pnl.toFixed(2),
        pnlPercent: pnlPercent.toFixed(2)
      });

      return {
        success: true,
        orderId,
        order,
        pnl,
        pnlPercent,
        position
      };

    } catch (error) {
      logger.error('Error closing position', {
        error: error.message,
        marketId,
        direction,
        positionId
      });
      throw error;
    }
  }

  /**
   * Check and execute stop loss / take profit for positions
   * @param {object} market - Current market data
   * @returns {Promise<Array>} Array of closed positions
   */
  async checkStopLossTakeProfit(market) {
    const marketId = market.marketId || market.id || market.conditionId || market.condition_id;
    if (!marketId) return [];

    const positions = positionTracker.getAllPositions(marketId);
    const closedPositions = [];

    // Check UP positions
    for (const position of positions.up || []) {
      const shouldClose = await this.shouldClosePosition(position, 'UP', market);
      if (shouldClose.close) {
        try {
          const result = await this.closePosition(marketId, 'UP', position.id, market);
          if (result) {
            closedPositions.push({ ...result, reason: shouldClose.reason });
          }
        } catch (error) {
          logger.error('Error closing UP position for stop loss/take profit', {
            error: error.message,
            positionId: position.id
          });
        }
      }
    }

    // Check DOWN positions
    for (const position of positions.down || []) {
      const shouldClose = await this.shouldClosePosition(position, 'DOWN', market);
      if (shouldClose.close) {
        try {
          const result = await this.closePosition(marketId, 'DOWN', position.id, market);
          if (result) {
            closedPositions.push({ ...result, reason: shouldClose.reason });
          }
        } catch (error) {
          logger.error('Error closing DOWN position for stop loss/take profit', {
            error: error.message,
            positionId: position.id
          });
        }
      }
    }

    return closedPositions;
  }

  /**
   * Check if position should be closed (stop loss or take profit)
   * @param {object} position - Position data
   * @param {string} direction - 'UP' or 'DOWN'
   * @param {object} market - Current market data
   * @returns {object} { close: boolean, reason: string }
   */
  async shouldClosePosition(position, direction, market) {
    // Get current price
    const bestBidAsk = direction === 'UP' 
      ? (market.bestBidAskUp || market.bestBidAsk?.up)
      : (market.bestBidAskDown || market.bestBidAsk?.down);

    if (!bestBidAsk || bestBidAsk.bid === null) {
      return { close: false, reason: 'No market price available' };
    }

    const currentPrice = bestBidAsk.bid; // Use bid for exit price
    const entryPrice = position.entryPrice;
    const betSizeUSD = position.betSizeUSD;

    // Calculate current value
    const currentValue = currentPrice * position.positionSize;
    const initialValue = entryPrice * position.positionSize;

    // Check stop loss (Rule #3)
    if (tradingRules.hasReachedStopLoss(initialValue, currentValue)) {
      const loss = initialValue - currentValue;
      const lossPercent = (loss / initialValue) * 100;
      return {
        close: true,
        reason: `Stop loss triggered: ${lossPercent.toFixed(2)}% loss (${loss.toFixed(2)} USD)`
      };
    }

    // Check take profit (Rule #4)
    if (tradingRules.hasReachedTakeProfit(initialValue, currentValue)) {
      const profit = currentValue - initialValue;
      const profitPercent = (profit / initialValue) * 100;
      return {
        close: true,
        reason: `Take profit triggered: ${profitPercent.toFixed(2)}% profit (${profit.toFixed(2)} USD)`
      };
    }

    return { close: false, reason: 'No stop loss or take profit triggered' };
  }

  /**
   * Get all open positions for a market
   * @param {string} marketId - Market ID
   * @returns {object} Positions grouped by direction
   */
  getPositions(marketId) {
    return positionTracker.getAllPositions(marketId);
  }

  /**
   * Get trading statistics
   * @returns {object} Trading stats
   */
  getStats() {
    return {
      tradingRules: tradingRules.getAllTradingRules(),
      initialized: this.initialized
    };
  }
}

module.exports = new TradingBot();

