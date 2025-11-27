/**
 * MODULE 4: Trade executor
 * Uses CLOB to place orders, retry on failure, cancel stale orders
 */

const clob = require('../polymarket/clob');
const risk = require('./risk');
const logger = require('./logger');

class Executor {
  constructor() {
    this.pendingOrders = [];
    this.maxRetries = 3;
  }

  /**
   * Execute a trading signal
   */
  async execute(signal, market) {
    if (!signal || signal.action === 'HOLD') {
      return null;
    }

    // Check risk limits
    const riskCheck = risk.canTrade();
    if (!riskCheck.allowed) {
      logger.warn('Trade blocked by risk manager', { reason: riskCheck.reason });
      return null;
    }

    try {
      const conditionId = market.id;
      const tokenId = signal.outcome === 'UP' ? 0 : 1; // Assuming 0=UP, 1=DOWN
      
      // Get current orderbook to determine price
      const bestBidAsk = await clob.getBestBidAsk(conditionId, tokenId);
      
      if (!bestBidAsk.bid || !bestBidAsk.ask) {
        logger.warn('No orderbook data available', { conditionId });
        return null;
      }

      // Calculate position size
      const positionSize = risk.calculatePositionSize(signal.edge);

      // Determine order price (use mid-price or slightly better)
      let orderPrice;
      if (signal.action === 'BUY_UP') {
        // Buy at ask price (or slightly below if we want to be aggressive)
        orderPrice = bestBidAsk.ask;
      } else if (signal.action === 'BUY_DOWN') {
        // Buy DOWN outcome at ask price
        orderPrice = bestBidAsk.ask;
      } else {
        logger.warn('Unknown signal action', { action: signal.action });
        return null;
      }

      // Check slippage
      const slippageCheck = risk.checkSlippage(orderPrice, orderPrice, 1.0);
      if (!slippageCheck.allowed) {
        logger.warn('Trade blocked by slippage', slippageCheck);
        return null;
      }

      // Place order with retry logic
      const order = await this.placeOrderWithRetry(
        conditionId,
        tokenId,
        positionSize,
        orderPrice,
        signal.action
      );

      if (order) {
        // Record position
        risk.addPosition({
          id: order.order_id || order.id,
          conditionId,
          tokenId,
          side: signal.action,
          size: positionSize,
          price: orderPrice,
          signal
        });

        logger.trade({
          orderId: order.order_id || order.id,
          side: signal.action,
          size: positionSize,
          price: orderPrice,
          conditionId
        });

        return order;
      }

      return null;
    } catch (error) {
      logger.error('Error executing trade', { error: error.message, signal });
      return null;
    }
  }

  /**
   * Place order with retry logic
   */
  async placeOrderWithRetry(conditionId, tokenId, size, price, action, retries = 0) {
    try {
      let order;
      
      if (action === 'BUY_UP' || action === 'BUY_DOWN') {
        order = await clob.placeBuyOrder(conditionId, tokenId, size, price);
      } else {
        throw new Error(`Unknown action: ${action}`);
      }

      return order;
    } catch (error) {
      if (retries < this.maxRetries) {
        logger.warn(`Order failed, retrying (${retries + 1}/${this.maxRetries})`, {
          error: error.message
        });
        await new Promise(resolve => setTimeout(resolve, 1000 * (retries + 1))); // Exponential backoff
        return this.placeOrderWithRetry(conditionId, tokenId, size, price, action, retries + 1);
      } else {
        logger.error('Order failed after retries', { error: error.message });
        throw error;
      }
    }
  }

  /**
   * Cancel stale orders
   */
  async cancelStaleOrders(maxAgeSeconds = 300) {
    try {
      const openOrders = await clob.getOpenOrders();
      const now = Date.now();
      
      for (const order of openOrders) {
        const orderAge = (now - new Date(order.created_at || order.timestamp).getTime()) / 1000;
        
        if (orderAge > maxAgeSeconds) {
          logger.info(`Canceling stale order`, { orderId: order.id, age: orderAge });
          await clob.cancelOrder(order.id);
        }
      }
    } catch (error) {
      logger.error('Error canceling stale orders', { error: error.message });
    }
  }
}

module.exports = new Executor();

