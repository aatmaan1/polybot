/**
 * MODULE 3: CLOB (Central Limit Order Book) client
 * Fetches orderbook, best bid/ask, places orders, cancels orders
 */

const { ClobClient } = require('@polymarket/clob-client');
const { getSecret, getUrl } = require('../utils/config');
const { mapOrderbook, mapMarketWithOrderbook } = require('./mapper');
const { Wallet } = require('ethers');
const axios = require('axios');

// Lazy load odds functions to avoid circular dependency
let extractUpProbability, getBestBidAsk;
function getOddsFunctions() {
  if (!extractUpProbability || !getBestBidAsk) {
    const oddsModule = require('./odds');
    extractUpProbability = oddsModule.extractUpProbability;
    getBestBidAsk = oddsModule.getBestBidAsk;
  }
  return { extractUpProbability, getBestBidAsk };
}

class PolymarketCLOB {
  constructor() {
    this.client = null;
    this.initialized = false;
  }

  /**
   * Initialize CLOB client
   */
  async initialize() {
    if (this.initialized) return;

    try {
      const privateKey = getSecret('privateKey');
      if (!privateKey || privateKey.trim() === '') {
        throw new Error('PRIVATE_KEY not found in secrets. Please set PRIVATE_KEY in .env or config/secrets.env');
      }

      // Validate private key format
      const cleanKey = privateKey.trim();
      if (!cleanKey.startsWith('0x') || cleanKey.length !== 66) {
        throw new Error(`Invalid PRIVATE_KEY format. Expected: 0x followed by 64 hex characters. Got: ${cleanKey.substring(0, 10)}...`);
      }

      // Create wallet signer from private key
      const wallet = new Wallet(cleanKey);
      
      // ClobClient constructor: (host, chainId, signer, creds, signatureType, funderAddress)
      this.client = new ClobClient(
        'https://clob.polymarket.com', // host (first parameter)
        137,                            // chainId (Polygon)
        wallet                          // signer (ethers Wallet)
      );

      // No need to call init() - the client is ready to use
      this.initialized = true;
      console.log('[CLOB] Initialized successfully');
    } catch (error) {
      console.error('[CLOB] Initialization error:', error.message);
      console.error('[CLOB] Please check PRIVATE_KEY_SETUP.md for instructions');
      throw error;
    }
  }

  /**
   * Get orderbook using direct REST API with actual token ID
   * This is the preferred method when you have the actual token ID from clobTokenIds
   * @param {string|number} tokenId - Actual token ID (ERC1155 token ID)
   * @returns {Promise<object|null>} Mapped orderbook
   */
  async getOrderbookByTokenId(tokenId) {
    try {
      if (!tokenId) {
        console.error('[CLOB] Invalid tokenId:', tokenId);
        return null;
      }

      const response = await axios.get('https://clob.polymarket.com/book', {
        params: { token_id: tokenId.toString() },
        timeout: 5000
      });

      if (!response.data || !response.data.bids || !response.data.asks) {
        console.warn('[CLOB] Invalid orderbook response', { tokenId });
        return null;
      }

      const mappedOrderbook = mapOrderbook(response.data);
      
      if (!mappedOrderbook || (!mappedOrderbook.bids || mappedOrderbook.bids.length === 0) ||
          (!mappedOrderbook.asks || mappedOrderbook.asks.length === 0)) {
        console.warn('[CLOB] Invalid or empty orderbook after mapping', { 
          tokenId,
          rawOrderbook: response.data 
        });
        return null;
      }

      return mappedOrderbook;
    } catch (error) {
      if (error.response && error.response.status === 404) {
        // Market might not have orderbook yet
        return null;
      }
      console.error('[CLOB] Error fetching orderbook by token ID:', error.message, { tokenId });
      return null;
    }
  }

  /**
   * Get orderbook for a market using conditionId and token index
   * @param {string} conditionId - Market condition ID
   * @param {number} tokenIndex - Token index (0 or 1)
   */
  async getOrderbook(conditionId, tokenIndex = 0) {
    try {
      if (!this.initialized) await this.initialize();

      if (!conditionId) {
        console.error('[CLOB] Invalid conditionId:', conditionId);
        return null;
      }

      // CLOB API token_id format: conditionId-tokenIndex
      // Remove 0x prefix from conditionId if present
      const cleanConditionId = conditionId.toString().replace(/^0x/i, '');
      const tokenIdStr = `${cleanConditionId}-${tokenIndex}`;

      const orderbook = await this.client.getOrderBook({
        token_id: tokenIdStr
      });

      if (!orderbook) {
        console.warn('[CLOB] Empty orderbook response', { conditionId, tokenIndex });
        return null;
      }

      const mappedOrderbook = mapOrderbook(orderbook);
      
      if (!mappedOrderbook || (!mappedOrderbook.bids || mappedOrderbook.bids.length === 0) ||
          (!mappedOrderbook.asks || mappedOrderbook.asks.length === 0)) {
        console.warn('[CLOB] Invalid or empty orderbook after mapping', { 
          conditionId, 
          tokenIndex,
          rawOrderbook: orderbook 
        });
        return null;
      }

      return mappedOrderbook;
    } catch (error) {
      console.error('[CLOB] Error fetching orderbook:', error.message, { conditionId, tokenIndex });
      return null;
    }
  }

  /**
   * Get best bid and ask for a market
   */
  async getBestBidAsk(conditionId, tokenId = 0) {
    const orderbook = await this.getOrderbook(conditionId, tokenId);
    if (!orderbook) return { bid: null, ask: null };

    const { getBestBidAsk } = getOddsFunctions();
    return getBestBidAsk(orderbook);
  }

  /**
   * Get market odds (mid-price probability)
   */
  async getMarketOdds(conditionId, tokenId = 0) {
    const orderbook = await this.getOrderbook(conditionId, tokenId);
    if (!orderbook) return null;

    const { extractUpProbability } = getOddsFunctions();
    return extractUpProbability(orderbook);
  }

  /**
   * Get live odds for UP and DOWN tokens using actual token IDs (PREFERRED METHOD)
   * Uses direct REST API with actual ERC1155 token IDs
   * @param {string|number} upTokenId - UP token ID from clobTokenIds
   * @param {string|number} downTokenId - DOWN token ID from clobTokenIds
   * @returns {Promise<object|null>} Object with up/down odds, bestBidAsk, and orderbooks
   */
  async getLiveOddsFromTokenIds(upTokenId, downTokenId) {
    try {
      if (!upTokenId || !downTokenId) {
        console.error('[CLOB] Missing required parameters:', { upTokenId, downTokenId });
        return null;
      }

      // Fetch orderbooks for both UP and DOWN tokens in parallel using direct REST API
      const [orderbookUp, orderbookDown] = await Promise.all([
        this.getOrderbookByTokenId(upTokenId),
        this.getOrderbookByTokenId(downTokenId)
      ]);

      if (!orderbookUp || !orderbookDown) {
        console.warn('[CLOB] Failed to get orderbooks', { 
          upTokenId, 
          downTokenId,
          hasUpOrderbook: !!orderbookUp,
          hasDownOrderbook: !!orderbookDown
        });
        return null;
      }

      // Extract odds from orderbooks
      const { extractUpProbability, getBestBidAsk } = getOddsFunctions();
      const oddsUp = extractUpProbability(orderbookUp);
      const oddsDown = extractUpProbability(orderbookDown);

      // Get best bid/ask for both tokens
      const bestBidAskUp = getBestBidAsk(orderbookUp);
      const bestBidAskDown = getBestBidAsk(orderbookDown);

      return {
        odds: {
          up: oddsUp,
          down: oddsDown
        },
        bestBidAsk: {
          up: bestBidAskUp,
          down: bestBidAskDown
        },
        orderbooks: {
          up: orderbookUp,
          down: orderbookDown
        },
        timestamp: Date.now()
      };
    } catch (error) {
      console.error('[CLOB] Error getting live odds from token IDs:', error.message, {
        upTokenId,
        downTokenId
      });
      return null;
    }
  }

  /**
   * Get live odds for UP and DOWN tokens using token indices (0 or 1)
   * Note: CLOB API uses indices, not actual ERC1155 token IDs
   * @param {string} conditionId - Market condition ID
   * @param {number} upTokenIndex - UP token index (0 or 1)
   * @param {number} downTokenIndex - DOWN token index (0 or 1)
   * @returns {Promise<object|null>} Object with up/down odds, bestBidAsk, and orderbooks
   */
  async getLiveOddsFromTokenIndices(conditionId, upTokenIndex, downTokenIndex) {
    try {
      if (!this.initialized) await this.initialize();

      if (!conditionId || upTokenIndex === undefined || downTokenIndex === undefined) {
        console.error('[CLOB] Missing required parameters:', { conditionId, upTokenIndex, downTokenIndex });
        return null;
      }

      // Fetch orderbooks for both UP and DOWN tokens in parallel
      const [orderbookUp, orderbookDown] = await Promise.all([
        this.getOrderbook(conditionId, upTokenIndex),
        this.getOrderbook(conditionId, downTokenIndex)
      ]);

      if (!orderbookUp || !orderbookDown) {
        console.warn('[CLOB] Failed to get orderbooks', { 
          conditionId, 
          upTokenIndex, 
          downTokenIndex,
          hasUpOrderbook: !!orderbookUp,
          hasDownOrderbook: !!orderbookDown
        });
        return null;
      }

      // Extract odds from orderbooks
      const { extractUpProbability, getBestBidAsk } = getOddsFunctions();
      const oddsUp = extractUpProbability(orderbookUp);
      const oddsDown = extractUpProbability(orderbookDown);

      // Get best bid/ask for both tokens
      const bestBidAskUp = getBestBidAsk(orderbookUp);
      const bestBidAskDown = getBestBidAsk(orderbookDown);

      return {
        odds: {
          up: oddsUp,
          down: oddsDown
        },
        bestBidAsk: {
          up: bestBidAskUp,
          down: bestBidAskDown
        },
        orderbooks: {
          up: orderbookUp,
          down: orderbookDown
        },
        timestamp: Date.now()
      };
    } catch (error) {
      console.error('[CLOB] Error getting live odds from token indices:', error.message, {
        conditionId,
        upTokenIndex,
        downTokenIndex
      });
      return null;
    }
  }


  /**
   * Place a buy order
   */
  async placeBuyOrder(conditionId, tokenId, size, price) {
    try {
      if (!this.initialized) await this.initialize();

      const order = await this.client.createOrder({
        token_id: `${conditionId}-${tokenId}`,
        price: price.toString(),
        side: 'BUY',
        size: size.toString(),
        fee_rate_bps: 0 // Adjust based on your fee tier
      });

      return order;
    } catch (error) {
      console.error('[CLOB] Error placing buy order:', error.message);
      throw error;
    }
  }

  /**
   * Place a sell order
   */
  async placeSellOrder(conditionId, tokenId, size, price) {
    try {
      if (!this.initialized) await this.initialize();

      const order = await this.client.createOrder({
        token_id: `${conditionId}-${tokenId}`,
        price: price.toString(),
        side: 'SELL',
        size: size.toString(),
        fee_rate_bps: 0
      });

      return order;
    } catch (error) {
      console.error('[CLOB] Error placing sell order:', error.message);
      throw error;
    }
  }

  /**
   * Cancel an order
   */
  async cancelOrder(orderId) {
    try {
      if (!this.initialized) await this.initialize();

      await this.client.cancelOrder({
        order_id: orderId
      });

      return true;
    } catch (error) {
      console.error('[CLOB] Error canceling order:', error.message);
      throw error;
    }
  }

  /**
   * Get user's open orders
   */
  async getOpenOrders() {
    try {
      if (!this.initialized) await this.initialize();

      const orders = await this.client.getOrders();
      return orders;
    } catch (error) {
      console.error('[CLOB] Error fetching open orders:', error.message);
      return [];
    }
  }
}

module.exports = new PolymarketCLOB();

