/**
 * MODULE 4: Trading Bot
 * Executes trades based on signals, following trading rules
 * 
 * Includes automatic redemption of tokens when markets close!
 */

const clob = require('../polymarket/clob');
const positionTracker = require('./position_tracker');
const tradingRules = require('./trading_rules');
const logger = require('./logger');
const redemptionService = require('./redemption_service');
const { isTradingEnabled } = require('../utils/config');

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  magenta: '\x1b[35m'
};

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
      
      // Initialize redemption service
      await redemptionService.initialize();
      
      this.initialized = true;
      logger.info('Trading bot initialized successfully (with redemption service)');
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

    // Check if trading is enabled
    if (!isTradingEnabled()) {
      logger.info('Trading disabled - Analysis only mode. Would have executed:', {
        action: signal?.action,
        edge: signal?.edge,
        reason: signal?.reason
      });
      return null;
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
      // Get actual token ID (required for order placement)
      // Use actual ERC1155 token ID, not conditionId-tokenIndex format
      let actualTokenId = tokenId;
      if (!actualTokenId || actualTokenId.toString().length < 10) {
        // Try to get from market data
        if (direction === 'UP') {
          actualTokenId = market.upTokenId || market.clobTokenIds?.[market.upTokenIndex || 0];
        } else {
          actualTokenId = market.downTokenId || market.clobTokenIds?.[market.downTokenIndex || 1];
        }
      }

      if (!actualTokenId || actualTokenId.toString().length < 10) {
        logger.error('Cannot place order - missing actual token ID', {
          marketId,
          direction,
          tokenIndex,
          market: {
            upTokenId: market.upTokenId,
            downTokenId: market.downTokenId,
            clobTokenIds: market.clobTokenIds
          }
        });
        return null;
      }

      // Ensure minimum order size (5 tokens minimum)
      const minSize = 5.0;
      const adjustedSize = Math.max(minSize, positionSize);
      const adjustedBetSizeUSD = adjustedSize * entryPrice;

      logger.info('Placing buy order', {
        marketId,
        direction,
        actualTokenId: actualTokenId.toString().substring(0, 20) + '...',
        positionSize: adjustedSize.toFixed(6),
        entryPrice: entryPrice.toFixed(6),
        betSizeUSD: adjustedBetSizeUSD.toFixed(2)
      });

      // Use the fixed placeBuyOrder method which handles:
      // - On-chain nonce retrieval
      // - Proper expiration ("0" for GTC)
      // - Correct tokenID format
      // - Order submission
      const orderResponse = await clob.placeBuyOrder(
        marketId,
        actualTokenId, // Use actual ERC1155 token ID
        adjustedSize.toFixed(6), // Ensure minimum size
        entryPrice.toString()
      );
      
      if (!orderResponse || !orderResponse.submitted) {
        logger.error('Order placement failed', {
          orderResponse,
          error: orderResponse?.response?.error
        });
        return null;
      }
      
      const order = orderResponse;

      // Extract order ID from submitted order
      const orderId = order.order_id || order.response?.orderID || order.id || order.hash || order.signature;
      const txHash = order.response?.hash || order.response?.txHash || order.response?.transaction_hash || orderId;
      
      // Generate transaction links
      const polymarketLink = market.slug 
        ? `https://polymarket.com/event/${market.slug}`
        : `https://polymarket.com/event/${marketId}`;
      const polygonExplorerLink = txHash && txHash.startsWith('0x')
        ? `https://polygonscan.com/tx/${txHash}`
        : null;
      
      // Record position in tracker with transaction info
      const position = {
        id: orderId,
        marketId,
        direction,
        tokenId: actualTokenId,
        entryPrice,
        positionSize: adjustedSize,
        betSizeUSD: adjustedBetSizeUSD,
        timestamp: Date.now(),
        orderId,
        txHash,
        polymarketLink,
        polygonExplorerLink,
        signal: {
          action: signal.action,
          edge: signal.edge?.edgeUp || signal.edge?.edgeDown || signal.edge,
          reason: signal.reason
        }
      };

      positionTracker.addPosition(marketId, direction, position);

      // Track market for automatic redemption when it closes
      redemptionService.trackMarket(market, position);

      // Verify order was actually placed by checking open orders
      if (orderId) {
        try {
          // Wait a moment for order to propagate
          await new Promise(resolve => setTimeout(resolve, 1000));
          
          const openOrders = await clob.getOpenOrders();
          const matchingOrder = openOrders.find(o => 
            (o.order_id === orderId || o.id === orderId || o.hash === orderId) ||
            (o.token_id === actualTokenId && parseFloat(o.size) === parseFloat(adjustedSize.toFixed(6)))
          );
          
          if (matchingOrder) {
            console.log(`${colors.green}✓ Order verified on-chain${colors.reset}`);
            // Update order ID if we found a better one
            if (matchingOrder.order_id && !orderId) {
              position.orderId = matchingOrder.order_id;
              position.id = matchingOrder.order_id;
            }
          } else {
            console.warn(`${colors.yellow}⚠️  Order not found in open orders. It may still be processing...${colors.reset}`);
          }
        } catch (error) {
          console.warn(`${colors.yellow}⚠️  Could not verify order on-chain:${colors.reset}`, error.message);
        }
      }

      // Log trade execution with transaction info
      logger.trade({
        orderId,
        txHash,
        action: signal.action,
        direction,
        marketId,
        positionSize: adjustedSize.toFixed(6),
        entryPrice: entryPrice.toFixed(6),
        betSizeUSD: adjustedBetSizeUSD,
        reason: signal.reason,
        polymarketLink,
        polygonExplorerLink
      });

      // Warn if order ID is still undefined
      if (!orderId) {
        console.warn(`\n${colors.yellow}[WARNING] Order ID is undefined! Order response structure:${colors.reset}`);
        console.warn(JSON.stringify(order, null, 2));
      }

      // Console output for trade execution
      console.log(`\n${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
      console.log(`${colors.bright}${colors.green}  ✅ TRADE EXECUTED SUCCESSFULLY${colors.reset}`);
      console.log(`${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
      console.log(`${colors.green}Direction:${colors.reset} ${direction}`);
      console.log(`${colors.green}Order ID:${colors.reset} ${orderId || colors.yellow + 'NOT FOUND - CHECK LOGS' + colors.reset}`);
      if (txHash && txHash !== orderId) {
        console.log(`${colors.green}Transaction Hash:${colors.reset} ${txHash}`);
      }
      if (!orderId) {
        console.log(`${colors.yellow}⚠️  WARNING: Order ID not found in response. Order may not have been placed successfully.${colors.reset}`);
        console.log(`${colors.yellow}⚠️  Please check PolyMarket account manually to verify trade execution.${colors.reset}`);
      }
      console.log(`${colors.green}Entry Price:${colors.reset} ${entryPrice.toFixed(6)} (${(entryPrice * 100).toFixed(2)}%)`);
      console.log(`${colors.green}Position Size:${colors.reset} ${adjustedSize.toFixed(6)} shares`);
      console.log(`${colors.green}Bet Size:${colors.reset} $${adjustedBetSizeUSD.toFixed(2)}`);
      console.log(`${colors.green}Market:${colors.reset} ${market.question || market.slug || marketId}`);
      console.log(`\n${colors.cyan}🔗 View on PolyMarket:${colors.reset} ${polymarketLink}`);
      if (polygonExplorerLink) {
        console.log(`${colors.cyan}🔗 View on Polygon Explorer:${colors.reset} ${polygonExplorerLink}`);
      }
      console.log(`${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);

      return {
        success: true,
        orderId,
        txHash,
        order,
        position,
        polymarketLink,
        polygonExplorerLink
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

    // Check if trading is enabled
    if (!isTradingEnabled()) {
      logger.info('Trading disabled - Analysis only mode. Would have closed position:', {
        marketId,
        direction,
        positionId
      });
      return null;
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
      // Get actual token ID from position or market data
      // Use actual ERC1155 token ID, not conditionId-tokenIndex format
      let actualTokenId = position.tokenId;
      
      if (!actualTokenId || actualTokenId.toString().length < 10) {
        // Try to get from market data
        if (direction === 'UP') {
          actualTokenId = market.upTokenId || market.clobTokenIds?.[market.upTokenIndex || 0];
        } else {
          actualTokenId = market.downTokenId || market.clobTokenIds?.[market.downTokenIndex || 1];
        }
      }

      if (!actualTokenId || actualTokenId.toString().length < 10) {
        logger.error('Cannot close position - missing actual token ID', {
          marketId,
          direction,
          positionId,
          positionTokenId: position.tokenId,
          market: {
            upTokenId: market.upTokenId,
            downTokenId: market.downTokenId,
            clobTokenIds: market.clobTokenIds
          }
        });
        return null;
      }

      // Ensure minimum order size (5 tokens minimum)
      const minSize = 5.0;
      const adjustedSize = Math.max(minSize, positionSize);

      logger.info('Closing position', {
        marketId,
        direction,
        positionId,
        actualTokenId: actualTokenId.toString().substring(0, 20) + '...',
        positionSize: adjustedSize.toFixed(6),
        entryPrice: position.entryPrice.toFixed(6),
        exitPrice: exitPrice.toFixed(6)
      });

      // Use the fixed placeSellOrder method which handles:
      // - On-chain nonce retrieval
      // - Proper expiration ("0" for GTC)
      // - Correct tokenID format
      // - Order submission
      const orderResponse = await clob.placeSellOrder(
        marketId,
        actualTokenId, // Use actual ERC1155 token ID
        adjustedSize.toFixed(6), // Ensure minimum size
        exitPrice.toString()
      );
      
      if (!orderResponse || !orderResponse.submitted) {
        logger.error('Sell order placement failed', {
          orderResponse,
          error: orderResponse?.response?.error
        });
        return null;
      }
      
      const order = orderResponse;

      // Extract order ID from submitted order
      const orderId = order.order_id || order.response?.orderID || order.id || order.hash || order.signature;
      const txHash = order.response?.hash || order.response?.txHash || order.response?.transaction_hash || orderId;

      // Generate transaction links
      const polymarketLink = market.slug 
        ? `https://polymarket.com/event/${market.slug}`
        : `https://polymarket.com/event/${marketId}`;
      const polygonExplorerLink = txHash && txHash.startsWith('0x')
        ? `https://polygonscan.com/tx/${txHash}`
        : null;

      // Remove position from tracker
      positionTracker.removePosition(marketId, direction, positionId);

      // Calculate PnL
      const pnl = (exitPrice - position.entryPrice) * positionSize;
      const pnlPercent = ((exitPrice - position.entryPrice) / position.entryPrice) * 100;

      // Console output for position close
      console.log(`\n${colors.bright}${colors.yellow}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
      console.log(`${colors.bright}${colors.yellow}  🔄 POSITION CLOSED${colors.reset}`);
      console.log(`${colors.bright}${colors.yellow}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
      console.log(`${colors.yellow}Direction:${colors.reset} ${direction}`);
      console.log(`${colors.yellow}Order ID:${colors.reset} ${orderId}`);
      if (txHash) {
        console.log(`${colors.yellow}Transaction Hash:${colors.reset} ${txHash}`);
      }
      console.log(`${colors.yellow}Entry Price:${colors.reset} ${position.entryPrice.toFixed(6)} (${(position.entryPrice * 100).toFixed(2)}%)`);
      console.log(`${colors.yellow}Exit Price:${colors.reset} ${exitPrice.toFixed(6)} (${(exitPrice * 100).toFixed(2)}%)`);
      console.log(`${colors.yellow}Position Size:${colors.reset} ${positionSize.toFixed(6)} shares`);
      const pnlColor = pnl >= 0 ? colors.green : colors.red;
      console.log(`${colors.yellow}P&L:${colors.reset} ${pnlColor}$${pnl.toFixed(2)} (${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(2)}%)${colors.reset}`);
      console.log(`\n${colors.cyan}🔗 View on PolyMarket:${colors.reset} ${polymarketLink}`);
      if (polygonExplorerLink) {
        console.log(`${colors.cyan}🔗 View on Polygon Explorer:${colors.reset} ${polygonExplorerLink}`);
      }
      console.log(`${colors.bright}${colors.yellow}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);

      logger.trade({
        orderId,
        txHash,
        action: 'SELL',
        direction,
        marketId,
        positionId,
        positionSize: positionSize.toFixed(6),
        entryPrice: position.entryPrice.toFixed(6),
        exitPrice: exitPrice.toFixed(6),
        pnl: pnl.toFixed(2),
        pnlPercent: pnlPercent.toFixed(2),
        polymarketLink,
        polygonExplorerLink
      });

      return {
        success: true,
        orderId,
        txHash,
        order,
        pnl,
        pnlPercent,
        position,
        polymarketLink,
        polygonExplorerLink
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

  /**
   * Check and redeem tokens from expired/resolved markets
   * Should be called periodically (e.g., every minute or every loop iteration)
   * @returns {Promise<Array>} Array of redemption results
   */
  async checkAndRedeemExpiredMarkets() {
    if (!this.initialized) {
      await this.initialize();
    }

    try {
      const results = await redemptionService.checkAllTrackedMarkets();
      
      if (results && results.length > 0) {
        const redeemed = results.filter(r => r && r.status === 'redeemed');
        if (redeemed.length > 0) {
          const totalReceived = redeemed.reduce((sum, r) => sum + (r.usdcReceived || 0), 0);
          console.log(`${colors.bright}${colors.green}💰 Redeemed ${redeemed.length} market(s), total: $${totalReceived.toFixed(2)} USDC.e${colors.reset}`);
        }
      }
      
      return results;
    } catch (error) {
      logger.error('Error checking expired markets', { error: error.message });
      return [];
    }
  }

  /**
   * Manually redeem tokens from a specific market
   * @param {string} slug - Market slug (e.g., 'btc-updown-15m-1764577800')
   * @returns {Promise<object>} Redemption result
   */
  async redeemMarket(slug) {
    if (!this.initialized) {
      await this.initialize();
    }

    return redemptionService.checkMarket(slug);
  }

  /**
   * Get all tracked markets pending redemption
   * @returns {object} Tracked markets
   */
  getTrackedMarkets() {
    return redemptionService.getTrackedMarkets();
  }

  /**
   * Get completed redemptions
   * @returns {Array} Completed redemptions
   */
  getCompletedRedemptions() {
    return redemptionService.getCompletedRedemptions();
  }

  /**
   * Add a market to track for redemption
   * @param {string} slug - Market slug
   * @param {string} conditionId - Condition ID (optional, will be fetched from Gamma)
   * @param {Date|string} endDate - Market end date
   * @param {string} question - Market question (optional)
   */
  trackMarketForRedemption(slug, conditionId, endDate, question = '') {
    redemptionService.addMarketToTrack(slug, conditionId, endDate, question);
  }
}

module.exports = new TradingBot();


