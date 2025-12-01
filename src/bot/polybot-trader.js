/**
 * POLYBOT TRADER
 * 
 * A comprehensive trading bot for Polymarket BTC Up/Down markets.
 * Handles: buying, selling, position tracking, and automatic redemption.
 * 
 * Usage:
 *   const trader = require('./polybot-trader');
 *   await trader.initialize();
 *   
 *   // Execute trade based on signal
 *   await trader.executeSignal('UP', 'BUY', 5);
 *   await trader.executeSignal('DOWN', 'SELL', 5);
 *   
 *   // Auto-redeem when market ends
 *   await trader.monitorAndRedeem();
 */

const { ethers } = require('ethers');
const axios = require('axios');
const { getSecret, getConfig } = require('../utils/config');
const { getMarketBySlug } = require('../polymarket/gamma');
const { findMarketsByTimeframe } = require('../polymarket/market_monitor');
const { getContracts } = require('@polymarket/order-utils');
const clob = require('../polymarket/clob');

// Constants
const POLYGON_RPC = 'https://polygon-rpc.com';
const CTF_CONTRACT = '0x4D97DCd97eC945f40cF65F87097ACe5EA0476045';
const CLOB_BOOK_API = 'https://clob.polymarket.com/book';

const CTF_ABI = [
  'function balanceOf(address,uint256) view returns (uint256)',
  'function isApprovedForAll(address,address) view returns (bool)',
  'function setApprovalForAll(address,bool)',
  'function getPositionId(address,bytes32,bytes32,uint256) view returns (uint256)',
  'function payoutDenominator(bytes32) view returns (uint256)',
  'function payoutNumerators(bytes32,uint256) view returns (uint256)',
  'function redeemPositions(address,bytes32,bytes32,uint256[],uint256)'
];

class PolybotTrader {
  constructor() {
    this.initialized = false;
    this.provider = null;
    this.wallet = null;
    this.ctfContract = null;
    this.contracts = null;
    
    // Current market being traded
    this.currentMarket = null;
    
    // Position tracking
    this.positions = {
      UP: { tokens: 0, avgPrice: 0, orders: [] },
      DOWN: { tokens: 0, avgPrice: 0, orders: [] }
    };
    
    // Trading config - load from config file if available
    const configFile = getConfig();
    const tradingConfig = configFile?.trading || {};
    
    this.config = {
      minOrderSize: 5,                                           // Minimum tokens per order
      minOrderValue: 1.50,                                       // Minimum USD value per order
      sellDiscountPct: 0.05,                                     // 5% below bid for instant fills
      maxSlippage: 0.02,                                         // 2% max slippage
      redemptionDelayMs: 60000,                                  // Wait 60s after market end before redemption
      fillVerifyDelayMs: 3000,                                   // Wait 3s before checking if order filled
      fillVerifyRetries: 3,                                      // Check up to 3 times for fill confirmation
      maxExposurePercent: tradingConfig.maxExposurePercent || 0.25  // Maximum 25% of portfolio can be in positions
    };
    
    // Track pending orders (not yet confirmed on-chain)
    this.pendingOrders = [];
    
    // USDC.e contract for balance checks
    this.usdcContract = null;
    this.USDC_E_ADDRESS = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174';
  }

  /**
   * Get USDC.e balance
   */
  async getUSDCBalance() {
    try {
      if (!this.usdcContract) {
        const ERC20_ABI = ['function balanceOf(address) view returns (uint256)'];
        this.usdcContract = new ethers.Contract(this.USDC_E_ADDRESS, ERC20_ABI, this.provider);
      }
      const balance = await this.usdcContract.balanceOf(this.wallet.address);
      return parseFloat(ethers.formatUnits(balance, 6));
    } catch (error) {
      console.log(`[PolybotTrader] Error getting USDC balance: ${error.message}`);
      return 0;
    }
  }

  /**
   * Get total portfolio value (USDC + token positions)
   * @returns {object} { usdc, tokenValue, totalValue, exposure, exposurePercent }
   */
  async getPortfolioValue() {
    try {
      const usdcBalance = await this.getUSDCBalance();
      
      let tokenValue = 0;
      
      if (this.currentMarket?.upTokenId && this.currentMarket?.downTokenId) {
        const balances = await this.getBalances();
        
        // Estimate token values at current market prices (using conservative bid prices)
        const upOdds = this.currentMarket?.oddsUp ?? 0.5;
        const downOdds = this.currentMarket?.oddsDown ?? 0.5;
        
        // Use bid prices for conservative valuation (what we could sell at)
        const upBid = this.currentMarket?.bestBidAskUp?.bid ?? upOdds * 0.95;
        const downBid = this.currentMarket?.bestBidAskDown?.bid ?? downOdds * 0.95;
        
        tokenValue = (balances.UP * upBid) + (balances.DOWN * downBid);
      }
      
      const totalValue = usdcBalance + tokenValue;
      const exposurePercent = totalValue > 0 ? (tokenValue / totalValue) : 0;
      
      return {
        usdc: usdcBalance,
        tokenValue,
        totalValue,
        exposure: tokenValue,
        exposurePercent
      };
    } catch (error) {
      console.log(`[PolybotTrader] Error getting portfolio value: ${error.message}`);
      return { usdc: 0, tokenValue: 0, totalValue: 0, exposure: 0, exposurePercent: 0 };
    }
  }

  /**
   * Check if a new trade would exceed max exposure limit
   * @param {number} tradeValue - Value of the proposed trade in USD
   * @returns {object} { allowed, currentExposure, newExposure, maxExposure, reason }
   */
  async checkExposureLimit(tradeValue) {
    const portfolio = await this.getPortfolioValue();
    const maxExposure = portfolio.totalValue * this.config.maxExposurePercent;
    const newExposure = portfolio.exposure + tradeValue;
    
    const allowed = newExposure <= maxExposure;
    
    return {
      allowed,
      currentExposure: portfolio.exposure,
      currentExposurePercent: portfolio.exposurePercent * 100,
      newExposure,
      newExposurePercent: portfolio.totalValue > 0 ? (newExposure / portfolio.totalValue) * 100 : 0,
      maxExposure,
      maxExposurePercent: this.config.maxExposurePercent * 100,
      portfolioValue: portfolio.totalValue,
      usdcBalance: portfolio.usdc,
      reason: allowed ? 'OK' : `Would exceed ${this.config.maxExposurePercent * 100}% max exposure (${(newExposure / portfolio.totalValue * 100).toFixed(1)}%)`
    };
  }

  /**
   * Calculate maximum trade size based on exposure limit
   * @returns {object} { maxTradeValue, currentExposure, availableExposure }
   */
  async getMaxTradeSize() {
    const portfolio = await this.getPortfolioValue();
    const maxExposure = portfolio.totalValue * this.config.maxExposurePercent;
    const availableExposure = Math.max(0, maxExposure - portfolio.exposure);
    
    return {
      maxTradeValue: availableExposure,
      currentExposure: portfolio.exposure,
      currentExposurePercent: portfolio.exposurePercent * 100,
      maxExposure,
      availableExposure,
      portfolioValue: portfolio.totalValue
    };
  }

  /**
   * Verify if an order actually filled by checking on-chain balance
   * @param {string} direction - 'UP' or 'DOWN'
   * @param {number} expectedIncrease - Expected token increase
   * @param {number} balanceBefore - Balance before order was placed
   * @returns {object} { filled: boolean, actualIncrease: number, newBalance: number }
   */
  async verifyOrderFill(direction, expectedIncrease, balanceBefore) {
    try {
      const tokenId = direction === 'UP' 
        ? this.currentMarket.upTokenId 
        : this.currentMarket.downTokenId;
      
      const currentBalance = await this.ctfContract.balanceOf(this.wallet.address, tokenId);
      const currentBalanceNum = parseFloat(ethers.formatUnits(currentBalance, 6));
      
      const actualIncrease = currentBalanceNum - balanceBefore;
      
      // Consider filled if we got at least 80% of expected tokens (allow for partial fills)
      const filled = actualIncrease >= (expectedIncrease * 0.8);
      
      return {
        filled,
        actualIncrease,
        newBalance: currentBalanceNum,
        balanceBefore
      };
    } catch (error) {
      console.log(`[PolybotTrader] Error verifying fill: ${error.message}`);
      return { filled: false, actualIncrease: 0, newBalance: 0, balanceBefore };
    }
  }

  /**
   * Wait for order fill with retries
   * @param {string} direction - 'UP' or 'DOWN'
   * @param {number} expectedIncrease - Expected token increase
   * @param {number} balanceBefore - Balance before order
   * @returns {object} Fill verification result
   */
  async waitForFill(direction, expectedIncrease, balanceBefore) {
    for (let i = 0; i < this.config.fillVerifyRetries; i++) {
      // Wait before checking
      await new Promise(r => setTimeout(r, this.config.fillVerifyDelayMs));
      
      const result = await this.verifyOrderFill(direction, expectedIncrease, balanceBefore);
      
      if (result.filled) {
        console.log(`[PolybotTrader] ✅ Order FILLED: +${result.actualIncrease.toFixed(2)} ${direction} tokens`);
        return result;
      }
      
      console.log(`[PolybotTrader] ⏳ Waiting for fill... (attempt ${i + 1}/${this.config.fillVerifyRetries})`);
    }
    
    // Final check
    const finalResult = await this.verifyOrderFill(direction, expectedIncrease, balanceBefore);
    return finalResult;
  }

  /**
   * Initialize the trader
   */
  async initialize() {
    if (this.initialized) return;

    try {
      const privateKey = getSecret('privateKey');
      if (!privateKey) throw new Error('PRIVATE_KEY not found in secrets');

      this.provider = new ethers.JsonRpcProvider(POLYGON_RPC);
      this.wallet = new ethers.Wallet(privateKey, this.provider);
      this.ctfContract = new ethers.Contract(CTF_CONTRACT, CTF_ABI, this.wallet);
      this.contracts = getContracts(137);

      // Initialize CLOB client
      await clob.initialize();

      // Ensure exchange is approved
      await this.ensureApproval();

      this.initialized = true;
      console.log('[PolybotTrader] Initialized');
      console.log('[PolybotTrader] Wallet:', this.wallet.address);
    } catch (error) {
      console.error('[PolybotTrader] Initialization failed:', error.message);
      throw error;
    }
  }

  /**
   * Ensure CTF tokens are approved for exchange
   */
  async ensureApproval() {
    const isApproved = await this.ctfContract.isApprovedForAll(
      this.wallet.address,
      this.contracts.Exchange
    );
    
    if (!isApproved) {
      console.log('[PolybotTrader] Approving exchange...');
      const tx = await this.ctfContract.setApprovalForAll(this.contracts.Exchange, true);
      await tx.wait();
      console.log('[PolybotTrader] Exchange approved');
    }
  }

  /**
   * Find and set the current market to trade
   * @param {string} timeframe - '15m', '1h', etc.
   * @param {string} marketSlug - Optional specific market slug
   */
  async setMarket(timeframe = '15m', marketSlug = null) {
    if (marketSlug) {
      this.currentMarket = await getMarketBySlug(marketSlug);
    } else {
      const markets = await findMarketsByTimeframe(timeframe);
      if (markets.length === 0) throw new Error('No markets found');
      
      // Get the earliest closing market with liquidity
      for (const market of markets) {
        const fullMarket = await getMarketBySlug(market.slug);
        if (fullMarket?.upTokenId && fullMarket?.downTokenId) {
          const hasLiquidity = await this.checkLiquidity(fullMarket);
          if (hasLiquidity) {
            this.currentMarket = fullMarket;
            break;
          }
        }
      }
    }

    if (!this.currentMarket) {
      throw new Error('No market with liquidity found');
    }

    console.log('[PolybotTrader] Market set:', this.currentMarket.question);
    console.log('[PolybotTrader] Slug:', this.currentMarket.slug);
    return this.currentMarket;
  }

  /**
   * Check if market has liquidity
   */
  async checkLiquidity(market) {
    try {
      const upBook = await this.getOrderbook(market.upTokenId);
      const downBook = await this.getOrderbook(market.downTokenId);
      return upBook.asks.length > 0 && upBook.bids.length > 0 &&
             downBook.asks.length > 0 && downBook.bids.length > 0;
    } catch {
      return false;
    }
  }

  /**
   * Get orderbook for a token
   */
  async getOrderbook(tokenId) {
    const resp = await axios.get(`${CLOB_BOOK_API}?token_id=${tokenId}`);
    const data = resp.data;
    return {
      asks: (data.asks || []).sort((a, b) => parseFloat(a.price) - parseFloat(b.price)),
      bids: (data.bids || []).sort((a, b) => parseFloat(b.price) - parseFloat(a.price)),
      minOrderSize: parseFloat(data.min_order_size || '5')
    };
  }

  /**
   * Get current token balances
   */
  async getBalances() {
    if (!this.currentMarket) throw new Error('No market set');

    const upBal = await this.ctfContract.balanceOf(this.wallet.address, this.currentMarket.upTokenId);
    const downBal = await this.ctfContract.balanceOf(this.wallet.address, this.currentMarket.downTokenId);

    return {
      UP: parseFloat(ethers.formatUnits(upBal, 6)),
      DOWN: parseFloat(ethers.formatUnits(downBal, 6))
    };
  }

  /**
   * Execute a trading signal from Module 2
   * @param {string} direction - 'UP' or 'DOWN'
   * @param {string} action - 'BUY' or 'SELL'
   * @param {number} size - Number of tokens (optional, will calculate if not provided)
   * @param {number} usdValue - USD value to trade (optional, alternative to size)
   */
  async executeSignal(direction, action, size = null, usdValue = null) {
    if (!this.initialized) await this.initialize();
    if (!this.currentMarket) throw new Error('No market set. Call setMarket() first');

    direction = direction.toUpperCase();
    action = action.toUpperCase();

    if (!['UP', 'DOWN'].includes(direction)) {
      throw new Error('Invalid direction. Use UP or DOWN');
    }
    if (!['BUY', 'SELL'].includes(action)) {
      throw new Error('Invalid action. Use BUY or SELL');
    }

    const tokenId = direction === 'UP' 
      ? this.currentMarket.upTokenId 
      : this.currentMarket.downTokenId;

    const orderbook = await this.getOrderbook(tokenId);
    
    if (action === 'BUY') {
      return await this.executeBuy(direction, tokenId, orderbook, size, usdValue);
    } else {
      return await this.executeSell(direction, tokenId, orderbook, size);
    }
  }

  /**
   * Execute a buy order with on-chain fill verification
   * Includes exposure limit check to prevent exceeding 25% portfolio risk
   */
  async executeBuy(direction, tokenId, orderbook, size, usdValue) {
    if (orderbook.asks.length === 0) {
      throw new Error('No asks in orderbook - cannot buy');
    }

    const askPrice = parseFloat(orderbook.asks[0].price);
    
    // Calculate size
    let orderSize = size;
    if (!orderSize && usdValue) {
      orderSize = Math.ceil(usdValue / askPrice);
    }
    if (!orderSize) {
      orderSize = Math.max(this.config.minOrderSize, Math.ceil(this.config.minOrderValue / askPrice));
    }

    // Ensure minimum size
    orderSize = Math.max(orderSize, orderbook.minOrderSize || this.config.minOrderSize);
    
    // Ensure minimum value
    let orderValue = orderSize * askPrice;
    if (orderValue < this.config.minOrderValue) {
      orderSize = Math.ceil(this.config.minOrderValue / askPrice);
      orderValue = orderSize * askPrice;
    }

    // ═══════════════════════════════════════════════════════════════════
    // EXPOSURE LIMIT CHECK - Max 25% of portfolio
    // ═══════════════════════════════════════════════════════════════════
    const exposureCheck = await this.checkExposureLimit(orderValue);
    
    console.log(`[PolybotTrader] 📊 Exposure Check:`);
    console.log(`[PolybotTrader]    Portfolio: $${exposureCheck.portfolioValue.toFixed(2)} (USDC: $${exposureCheck.usdcBalance.toFixed(2)})`);
    console.log(`[PolybotTrader]    Current Exposure: $${exposureCheck.currentExposure.toFixed(2)} (${exposureCheck.currentExposurePercent.toFixed(1)}%)`);
    console.log(`[PolybotTrader]    Trade Value: $${orderValue.toFixed(2)}`);
    console.log(`[PolybotTrader]    New Exposure: $${exposureCheck.newExposure.toFixed(2)} (${exposureCheck.newExposurePercent.toFixed(1)}%)`);
    console.log(`[PolybotTrader]    Max Allowed: $${exposureCheck.maxExposure.toFixed(2)} (${exposureCheck.maxExposurePercent.toFixed(0)}%)`);
    
    if (!exposureCheck.allowed) {
      console.log(`[PolybotTrader] ⛔ BLOCKED: ${exposureCheck.reason}`);
      
      // Calculate what size we CAN trade
      const maxTrade = await this.getMaxTradeSize();
      
      if (maxTrade.availableExposure < this.config.minOrderValue) {
        console.log(`[PolybotTrader]    No available exposure for new trades`);
        return {
          success: false,
          blocked: true,
          reason: 'EXPOSURE_LIMIT_REACHED',
          message: `Max exposure limit (${this.config.maxExposurePercent * 100}%) reached. Current: ${exposureCheck.currentExposurePercent.toFixed(1)}%`,
          currentExposure: exposureCheck.currentExposure,
          maxExposure: exposureCheck.maxExposure,
          portfolioValue: exposureCheck.portfolioValue
        };
      }
      
      // Reduce order size to fit within limit
      const maxOrderValue = maxTrade.availableExposure;
      const reducedSize = Math.floor(maxOrderValue / askPrice);
      
      if (reducedSize < this.config.minOrderSize) {
        console.log(`[PolybotTrader]    Reduced size (${reducedSize}) below minimum (${this.config.minOrderSize})`);
        return {
          success: false,
          blocked: true,
          reason: 'EXPOSURE_LIMIT_REACHED',
          message: `Cannot trade - reduced size below minimum`,
          availableExposure: maxTrade.availableExposure
        };
      }
      
      console.log(`[PolybotTrader] 📉 Reducing order: ${orderSize} → ${reducedSize} tokens`);
      orderSize = reducedSize;
      orderValue = orderSize * askPrice;
    }
    
    console.log(`[PolybotTrader] ✅ Exposure check passed`);
    // ═══════════════════════════════════════════════════════════════════

    // Get balance BEFORE placing order (for fill verification)
    const balanceBefore = await this.ctfContract.balanceOf(this.wallet.address, tokenId);
    const balanceBeforeNum = parseFloat(ethers.formatUnits(balanceBefore, 6));

    console.log(`[PolybotTrader] BUY ${orderSize} ${direction} @ $${askPrice} ($${orderValue.toFixed(2)})`);
    console.log(`[PolybotTrader] Balance before: ${balanceBeforeNum.toFixed(2)} ${direction} tokens`);

    // Reset nonce cache for fresh order
    clob.nonceCache = null;

    const result = await clob.placeBuyOrder(
      this.currentMarket.conditionId,
      tokenId,
      orderSize.toString(),
      askPrice.toString()
    );

    if (result?.submitted) {
      console.log(`[PolybotTrader] 📤 BUY ${direction} order SUBMITTED (waiting for fill...)`);
      
      const orderId = result.order_id || result.response?.orderID;
      
      // Wait for and verify the fill on-chain
      const fillResult = await this.waitForFill(direction, orderSize, balanceBeforeNum);
      
      if (fillResult.filled) {
        // Order actually filled - track the position
        const actualSize = fillResult.actualIncrease;
        
        this.positions[direction].orders.push({
          action: 'BUY',
          size: actualSize,
          price: askPrice,
          time: new Date().toISOString(),
          orderId: orderId,
          verified: true
        });

        // Update token count
        this.positions[direction].tokens = fillResult.newBalance;

        return {
          success: true,
          filled: true,
          direction,
          action: 'BUY',
          size: actualSize,
          price: askPrice,
          value: actualSize * askPrice,
          orderId: orderId,
          balanceBefore: balanceBeforeNum,
          balanceAfter: fillResult.newBalance
        };
      } else {
        // Order submitted but NOT filled
        console.log(`[PolybotTrader] ⚠️ Order SUBMITTED but NOT FILLED`);
        console.log(`[PolybotTrader]    Balance unchanged: ${fillResult.newBalance.toFixed(2)} ${direction} tokens`);
        console.log(`[PolybotTrader]    Order may be pending in orderbook as a limit order`);
        
        // Add to pending orders (not confirmed positions)
        this.pendingOrders.push({
          direction,
          action: 'BUY',
          size: orderSize,
          price: askPrice,
          orderId: orderId,
          time: new Date().toISOString(),
          status: 'PENDING'
        });
        
        return {
          success: true,
          filled: false,
          direction,
          action: 'BUY',
          size: orderSize,
          price: askPrice,
          value: orderSize * askPrice,
          orderId: orderId,
          status: 'PENDING_NOT_FILLED',
          message: 'Order submitted but not filled - may be pending as limit order'
        };
      }
    } else {
      throw new Error(`Buy failed: ${JSON.stringify(result?.response?.error || result)}`);
    }
  }

  /**
   * Execute a sell order with on-chain fill verification
   */
  async executeSell(direction, tokenId, orderbook, size) {
    if (orderbook.bids.length === 0) {
      throw new Error('No bids in orderbook - cannot sell');
    }

    // Get actual on-chain balance
    const balanceBefore = await this.ctfContract.balanceOf(this.wallet.address, tokenId);
    const balanceBeforeNum = parseFloat(ethers.formatUnits(balanceBefore, 6));

    if (balanceBeforeNum < this.config.minOrderSize) {
      throw new Error(`Not enough ${direction} tokens. Have: ${balanceBeforeNum.toFixed(2)}, Need: ${this.config.minOrderSize}`);
    }

    // Calculate size
    let orderSize = size || Math.floor(balanceBeforeNum / 2); // Default: sell half
    orderSize = Math.min(orderSize, balanceBeforeNum);
    orderSize = Math.max(orderSize, this.config.minOrderSize);

    // Price below bid for instant fill
    const bidPrice = parseFloat(orderbook.bids[0].price);
    const sellPrice = (bidPrice * (1 - this.config.sellDiscountPct)).toFixed(2);

    console.log(`[PolybotTrader] SELL ${orderSize} ${direction} @ $${sellPrice} (bid: $${bidPrice})`);
    console.log(`[PolybotTrader] Balance before: ${balanceBeforeNum.toFixed(2)} ${direction} tokens`);

    // Reset nonce cache for fresh order
    clob.nonceCache = null;

    const result = await clob.placeSellOrder(
      this.currentMarket.conditionId,
      tokenId,
      orderSize.toString(),
      sellPrice
    );

    if (result?.submitted) {
      console.log(`[PolybotTrader] 📤 SELL ${direction} order SUBMITTED (waiting for fill...)`);
      
      const orderId = result.order_id || result.response?.orderID;
      
      // Wait and verify the sell (balance should decrease)
      await new Promise(r => setTimeout(r, this.config.fillVerifyDelayMs));
      
      const balanceAfter = await this.ctfContract.balanceOf(this.wallet.address, tokenId);
      const balanceAfterNum = parseFloat(ethers.formatUnits(balanceAfter, 6));
      const actualDecrease = balanceBeforeNum - balanceAfterNum;
      
      if (actualDecrease >= (orderSize * 0.8)) {
        // Sell filled
        console.log(`[PolybotTrader] ✅ SELL FILLED: -${actualDecrease.toFixed(2)} ${direction} tokens`);
        
        this.positions[direction].orders.push({
          action: 'SELL',
          size: actualDecrease,
          price: parseFloat(sellPrice),
          time: new Date().toISOString(),
          orderId: orderId,
          verified: true
        });

        // Update token count
        this.positions[direction].tokens = balanceAfterNum;

        return {
          success: true,
          filled: true,
          direction,
          action: 'SELL',
          size: actualDecrease,
          price: parseFloat(sellPrice),
          value: actualDecrease * parseFloat(sellPrice),
          orderId: orderId,
          balanceBefore: balanceBeforeNum,
          balanceAfter: balanceAfterNum
        };
      } else {
        console.log(`[PolybotTrader] ⚠️ SELL order SUBMITTED but NOT FILLED`);
        
        return {
          success: true,
          filled: false,
          direction,
          action: 'SELL',
          size: orderSize,
          price: parseFloat(sellPrice),
          orderId: orderId,
          status: 'PENDING_NOT_FILLED'
        };
      }
    } else {
      throw new Error(`Sell failed: ${JSON.stringify(result?.response?.error || result)}`);
    }
  }

  /**
   * Sync positions from on-chain balances (source of truth)
   * Call this to refresh position tracking from actual blockchain state
   */
  async syncPositionsFromChain() {
    if (!this.currentMarket?.upTokenId || !this.currentMarket?.downTokenId) {
      return null;
    }

    try {
      const balances = await this.getBalances();
      
      // Update internal position tracking to match on-chain reality
      this.positions.UP.tokens = balances.UP;
      this.positions.DOWN.tokens = balances.DOWN;
      
      console.log(`[PolybotTrader] 🔄 Synced positions from chain:`);
      console.log(`[PolybotTrader]    UP: ${balances.UP.toFixed(2)} tokens`);
      console.log(`[PolybotTrader]    DOWN: ${balances.DOWN.toFixed(2)} tokens`);
      
      return balances;
    } catch (error) {
      console.log(`[PolybotTrader] Error syncing positions: ${error.message}`);
      return null;
    }
  }

  /**
   * Check if we have an actual on-chain position
   * @param {string} direction - 'UP' or 'DOWN'
   * @returns {boolean} True if we have tokens on-chain
   */
  async hasOnChainPosition(direction) {
    try {
      const balances = await this.getBalances();
      return balances[direction] >= this.config.minOrderSize;
    } catch {
      return false;
    }
  }

  /**
   * Check if market has ended
   */
  isMarketEnded() {
    if (!this.currentMarket?.endDate && !this.currentMarket?.end_date_iso) {
      return false;
    }
    const endTime = new Date(this.currentMarket.endDate || this.currentMarket.end_date_iso).getTime();
    return Date.now() >= endTime;
  }

  /**
   * Check if market is settled on-chain
   */
  async isMarketSettled() {
    if (!this.currentMarket?.conditionId) return false;
    
    const conditionId = this.currentMarket.conditionId.startsWith('0x') 
      ? this.currentMarket.conditionId 
      : '0x' + this.currentMarket.conditionId;
    
    try {
      const payoutDenom = await this.ctfContract.payoutDenominator(conditionId);
      return payoutDenom === 1n;
    } catch {
      return false;
    }
  }

  /**
   * Redeem winning tokens
   */
  async redeem() {
    if (!this.initialized) await this.initialize();
    if (!this.currentMarket) throw new Error('No market set');

    console.log('[PolybotTrader] Checking redemption...');

    const conditionId = this.currentMarket.conditionId.startsWith('0x')
      ? this.currentMarket.conditionId
      : '0x' + this.currentMarket.conditionId;

    // Check settlement
    const settled = await this.isMarketSettled();
    if (!settled) {
      console.log('[PolybotTrader] Market not settled yet');
      return { success: false, reason: 'not_settled' };
    }

    // Get winning outcome
    const upPayout = await this.ctfContract.payoutNumerators(conditionId, 1);
    const downPayout = await this.ctfContract.payoutNumerators(conditionId, 2);
    
    const winner = upPayout > 0n ? 'UP' : downPayout > 0n ? 'DOWN' : null;
    if (!winner) {
      console.log('[PolybotTrader] No clear winner');
      return { success: false, reason: 'no_winner' };
    }

    console.log(`[PolybotTrader] Winner: ${winner}`);

    // Get position ID and balance
    const parentCollectionId = '0x0000000000000000000000000000000000000000000000000000000000000000';
    const indexSet = winner === 'UP' ? 1 : 2;
    
    const positionId = await this.ctfContract.getPositionId(
      this.contracts.Collateral,
      parentCollectionId,
      conditionId,
      indexSet
    );

    const balance = await this.ctfContract.balanceOf(this.wallet.address, positionId);
    const balanceNum = parseFloat(ethers.formatUnits(balance, 6));

    if (balanceNum === 0) {
      console.log('[PolybotTrader] No winning tokens to redeem');
      return { success: false, reason: 'no_balance' };
    }

    console.log(`[PolybotTrader] Redeeming ${balanceNum} ${winner} tokens...`);

    // Execute redemption
    const tx = await this.ctfContract.redeemPositions(
      this.contracts.Collateral,
      parentCollectionId,
      conditionId,
      [indexSet],
      balance,
      { gasLimit: 500000 }
    );

    const receipt = await tx.wait();

    if (receipt.status === 1) {
      console.log(`[PolybotTrader] ✅ Redeemed! TX: ${receipt.hash}`);
      return {
        success: true,
        winner,
        amount: balanceNum,
        txHash: receipt.hash
      };
    } else {
      throw new Error('Redemption transaction failed');
    }
  }

  /**
   * Monitor market and auto-redeem when ended
   * @param {number} checkIntervalMs - How often to check (default 30s)
   */
  async monitorAndRedeem(checkIntervalMs = 30000) {
    if (!this.currentMarket) throw new Error('No market set');

    console.log('[PolybotTrader] Starting market monitor...');
    console.log(`[PolybotTrader] Market: ${this.currentMarket.question}`);

    const endTime = new Date(this.currentMarket.endDate || this.currentMarket.end_date_iso).getTime();
    
    return new Promise((resolve) => {
      const check = async () => {
        const now = Date.now();
        
        if (now < endTime) {
          const remaining = Math.ceil((endTime - now) / 60000);
          console.log(`[PolybotTrader] Market ends in ${remaining} minutes`);
          setTimeout(check, checkIntervalMs);
          return;
        }

        console.log('[PolybotTrader] Market ended, waiting for settlement...');
        await new Promise(r => setTimeout(r, this.config.redemptionDelayMs));

        // Check settlement and redeem
        const settled = await this.isMarketSettled();
        if (settled) {
          const result = await this.redeem();
          resolve(result);
        } else {
          console.log('[PolybotTrader] Not settled yet, checking again...');
          setTimeout(check, checkIntervalMs);
        }
      };

      check();
    });
  }

  /**
   * Get current status
   */
  async getStatus() {
    const balances = await this.getBalances();
    const ended = this.isMarketEnded();
    const settled = await this.isMarketSettled();

    return {
      market: this.currentMarket?.question,
      slug: this.currentMarket?.slug,
      balances,
      positions: this.positions,
      marketEnded: ended,
      marketSettled: settled,
      wallet: this.wallet?.address
    };
  }

  /**
   * Quick trade helper - buy both sides for hedging
   * @param {number} upSize - UP tokens to buy
   * @param {number} downSize - DOWN tokens to buy
   */
  async buyBothSides(upSize = null, downSize = null) {
    const results = { UP: null, DOWN: null };
    
    try {
      results.UP = await this.executeSignal('UP', 'BUY', upSize);
    } catch (e) {
      results.UP = { success: false, error: e.message };
    }

    // Small delay between orders
    await new Promise(r => setTimeout(r, 2000));

    try {
      results.DOWN = await this.executeSignal('DOWN', 'BUY', downSize);
    } catch (e) {
      results.DOWN = { success: false, error: e.message };
    }

    return results;
  }

  /**
   * Close all positions - sell everything
   */
  async closeAllPositions() {
    const balances = await this.getBalances();
    const results = { UP: null, DOWN: null };

    if (balances.UP >= this.config.minOrderSize) {
      try {
        results.UP = await this.executeSignal('UP', 'SELL', balances.UP);
      } catch (e) {
        results.UP = { success: false, error: e.message };
      }
    }

    await new Promise(r => setTimeout(r, 2000));

    if (balances.DOWN >= this.config.minOrderSize) {
      try {
        results.DOWN = await this.executeSignal('DOWN', 'SELL', balances.DOWN);
      } catch (e) {
        results.DOWN = { success: false, error: e.message };
      }
    }

    return results;
  }
}

// Export singleton instance
module.exports = new PolybotTrader();

