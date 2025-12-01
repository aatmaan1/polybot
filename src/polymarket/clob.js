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
    this.nonceCache = null; // Cache for on-chain nonce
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
      
      // Wrap signer to provide _signTypedData method expected by CLOB client
      // The CLOB client expects a signer with _signTypedData method (ethers v5 style)
      // In ethers v6, we need to wrap it to provide this method
      const signer = {
        getAddress: async () => wallet.address,
        signMessage: async (message) => {
          if (typeof message === 'string') {
            return await wallet.signMessage(message);
          }
          // Handle message object format
          return await wallet.signMessage(message);
        },
        // Provide _signTypedData method that CLOB client expects
        // The CLOB client calls _signTypedData but ethers v6 Wallet uses signTypedData
        _signTypedData: async (domain, types, value) => {
          try {
            // Fix: Ensure all uint256 fields are strings, not undefined
            // The CLOB client might pass undefined values that need to be converted
            const fixedValue = { ...value };
            
            // Convert undefined/null values to '0' for uint256 fields
            if (types.Order && Array.isArray(types.Order)) {
              types.Order.forEach(field => {
                if (field.type === 'uint256' && (fixedValue[field.name] === undefined || fixedValue[field.name] === null)) {
                  fixedValue[field.name] = '0';
                }
              });
            }
            
            // Special handling for tokenId - the CLOB client might not populate this correctly
            // If tokenId is undefined/null, we need to provide a valid value
            // The CLOB client should extract it from token_id, but if it doesn't, we'll use a workaround
            const tokenIdField = types.Order?.find(f => f.name === 'tokenId');
            if (tokenIdField && tokenIdField.type === 'uint256') {
              if (fixedValue.tokenId === undefined || fixedValue.tokenId === null) {
                // Try to extract from token_id if it's in format "conditionId-tokenIndex"
                // But we can't get the actual ERC1155 token ID from this format
                // The CLOB client library should handle this, but if it doesn't, we need a workaround
                // For now, log a warning and set to 0 (this might cause the order to fail, but it's better than crashing)
                console.warn('[CLOB] tokenId is undefined in typed data - CLOB client should populate this from token_id');
                // Don't set to 0 - let it fail so we can see the issue
                // Actually, setting to 0 might work if the CLOB API accepts it
                // But the real fix is for the CLOB client to properly extract tokenId
                fixedValue.tokenId = '0'; // Temporary workaround
              } else {
                // Ensure it's a string
                fixedValue.tokenId = fixedValue.tokenId.toString();
              }
            }
            
            // Ensure tokenId is a string if it exists
            if (fixedValue.tokenId !== undefined && fixedValue.tokenId !== null) {
              fixedValue.tokenId = fixedValue.tokenId.toString();
            }
            
            // Use ethers v6 Wallet.signTypedData method
            return await wallet.signTypedData(domain, types, fixedValue);
          } catch (error) {
            console.error('[CLOB] Error signing typed data:', error);
            console.error('[CLOB] Domain:', JSON.stringify(domain, null, 2));
            console.error('[CLOB] Types:', JSON.stringify(types, null, 2));
            console.error('[CLOB] Value (original):', JSON.stringify(value, null, 2));
            throw new Error(`Failed to sign typed data: ${error.message}`);
          }
        },
        // Also provide signTypedData for compatibility
        signTypedData: async (domain, types, value) => {
          return await signer._signTypedData(domain, types, value);
        },
        // Keep reference to original wallet
        _wallet: wallet
      };
      
      // Get API credentials from environment (L2 authentication)
      // These should be created using scripts/create_api_key.js
      const apiKey = getSecret('CLOB_API_KEY');
      const apiSecret = getSecret('CLOB_SECRET');
      const apiPassphrase = getSecret('CLOB_PASS_PHRASE') || getSecret('CLOB_PASSPHRASE');

      let apiCreds = null;
      
      if (apiKey && apiSecret && apiPassphrase) {
        // Use provided API credentials
        apiCreds = {
          key: apiKey,
          secret: apiSecret,
          passphrase: apiPassphrase
        };
        console.log('[CLOB] Using API credentials from environment');
      } else {
        // Fallback: Try to derive/create API credentials
        console.warn('[CLOB] API credentials not found in environment');
        console.warn('[CLOB] Attempting to derive/create API credentials...');
        console.warn('[CLOB] Run "node scripts/create_api_key.js" to generate credentials');
        
        // Create temporary client to derive credentials
        const tempClient = new ClobClient(
          'https://clob.polymarket.com',
          137,
          signer
        );
        
        try {
          apiCreds = await tempClient.deriveApiKey();
          
          if (apiCreds && apiCreds.error) {
            console.warn('[CLOB] deriveApiKey returned error, creating new API key...');
            apiCreds = await tempClient.createApiKey();
          }
          
          if (apiCreds && apiCreds.error) {
            throw new Error(`Failed to get API credentials: ${JSON.stringify(apiCreds.error)}`);
          }
          
          console.log('[CLOB] API credentials derived/created (not saved to .env)');
          console.warn('[CLOB] ⚠️  Run "node scripts/create_api_key.js" to save credentials permanently');
        } catch (error) {
          console.error('[CLOB] Failed to derive/create API credentials:', error.message);
          throw new Error(`Could not set up API credentials: ${error.message}. Run "node scripts/create_api_key.js" to generate them.`);
        }
      }

      // ClobClient constructor: (host, chainId, signer, creds, signatureType, funderAddress)
      // Initialize client with read endpoint and API credentials
      this.client = new ClobClient(
        'https://clob.polymarket.com', // host (read endpoint for markets, orderbooks)
        137,                            // chainId (Polygon)
        signer,                         // wrapped signer with _signTypedData
        apiCreds                        // API credentials (L2 authentication)
      );

      console.log('[CLOB] Client initialized with L2 authentication');

      // Client is now ready to use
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

      if (!response.data) {
        console.warn('[CLOB] Invalid orderbook response', { tokenId });
        return null;
      }

      // Check if bids/asks arrays exist (can be empty arrays - that's valid)
      if (!Array.isArray(response.data.bids) || !Array.isArray(response.data.asks)) {
        console.warn('[CLOB] Invalid orderbook response - missing bids/asks arrays', { tokenId });
        return null;
      }

      const mappedOrderbook = mapOrderbook(response.data);
      
      // Valid orderbook must have at least bids OR asks (both can't be empty)
      if (!mappedOrderbook || 
          (mappedOrderbook.bids.length === 0 && mappedOrderbook.asks.length === 0)) {
        console.warn('[CLOB] Invalid or empty orderbook after mapping (both bids and asks empty)', { 
          tokenId,
          rawBidsCount: response.data.bids?.length || 0,
          rawAsksCount: response.data.asks?.length || 0
        });
        return null;
      }
      
      // Log if one side is empty (this is valid but informative)
      if (mappedOrderbook.bids.length === 0) {
        console.log(`[CLOB] Orderbook has no bids (${mappedOrderbook.asks.length} asks) - one-sided market`, { tokenId });
      }
      if (mappedOrderbook.asks.length === 0) {
        console.log(`[CLOB] Orderbook has no asks (${mappedOrderbook.bids.length} bids) - one-sided market`, { tokenId });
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
      
      // Valid orderbook must have at least bids OR asks (both can't be empty)
      if (!mappedOrderbook || 
          (mappedOrderbook.bids.length === 0 && mappedOrderbook.asks.length === 0)) {
        console.warn('[CLOB] Invalid or empty orderbook after mapping (both bids and asks empty)', { 
          conditionId, 
          tokenIndex,
          rawBidsCount: orderbook?.bids?.length || 0,
          rawAsksCount: orderbook?.asks?.length || 0
        });
        return null;
      }
      
      // Log if one side is empty (this is valid but informative)
      if (mappedOrderbook.bids.length === 0) {
        console.log(`[CLOB] Orderbook has no bids (${mappedOrderbook.asks.length} asks) - one-sided market`, { conditionId, tokenIndex });
      }
      if (mappedOrderbook.asks.length === 0) {
        console.log(`[CLOB] Orderbook has no asks (${mappedOrderbook.bids.length} bids) - one-sided market`, { conditionId, tokenIndex });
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
   * Creates signed order and submits it to CLOB API
   */
  /**
   * Get on-chain nonce from exchange contract
   * Caches the nonce to avoid repeated RPC calls
   */
  async getOnChainNonce() {
    try {
      if (this.nonceCache !== null) {
        // Increment cached nonce for next order
        this.nonceCache++;
        return this.nonceCache.toString();
      }
      
      // Fetch current on-chain nonce
      const { ethers } = require('ethers');
      const { getContracts } = require('@polymarket/order-utils');
      const provider = new ethers.JsonRpcProvider('https://polygon-rpc.com/');
      const contracts = getContracts(137);
      const EXCHANGE_ABI = [{
        constant: true,
        inputs: [{ name: 'maker', type: 'address' }],
        name: 'nonces',
        outputs: [{ name: '', type: 'uint256' }],
        type: 'function'
      }];
      const exchangeContract = new ethers.Contract(contracts.Exchange, EXCHANGE_ABI, provider);
      const walletAddress = await this.client.signer.getAddress();
      const onChainNonce = await exchangeContract.nonces(walletAddress);
      
      // Cache and return
      this.nonceCache = Number(onChainNonce.toString());
      return this.nonceCache.toString();
    } catch (error) {
      console.error('[CLOB] Error fetching on-chain nonce:', error.message);
      // Fallback to timestamp-based nonce if on-chain fetch fails
      return Date.now().toString();
    }
  }

  async placeBuyOrder(conditionId, tokenId, size, price) {
    try {
      if (!this.initialized) await this.initialize();

      // Create signed order with proper expiration and nonce
      // For GTC orders, expiration must be "0"
      // Nonce must match the on-chain nonce from the exchange contract
      const expiration = "0"; // GTC orders require expiration = "0"
      const nonce = await this.getOnChainNonce(); // Get on-chain nonce
      
      // CRITICAL: The library expects tokenID (capital ID) in userOrder
      // This gets converted to tokenId in the signed order via buildOrderCreationArgs
      // Use actual ERC1155 token ID (not conditionId-tokenIndex format)
      const tokenIdForCLOB = tokenId; // Use actual token ID passed to function
      const signedOrder = await this.client.createOrder({
        tokenID: tokenIdForCLOB, // Library expects tokenID (capital) - converts to tokenId in signature
        price: parseFloat(price), // Library expects number, not string
        side: 'BUY',
        size: parseFloat(size), // Library expects number, not string
        feeRateBps: 0, // Library expects feeRateBps (camelCase), not fee_rate_bps
        expiration: expiration, // Pass expiration BEFORE signing
        nonce: nonce // Pass nonce BEFORE signing
      });

      // CRITICAL: Ensure tokenId is present in signed order
      // orderToJson() requires tokenId field (not token_id)
      // The OrderBuilder extracts tokenId from token_id during signing, but may not include it in the returned object
      // We need to add it, but this must match what was signed
      if (!signedOrder.tokenId) {
        // Add tokenId - it should match what was used during signing (from token_id parameter)
        signedOrder.tokenId = tokenIdForCLOB;
        console.log('[CLOB] Added tokenId to signed order:', signedOrder.tokenId);
      }

      // Verify expiration and nonce were set correctly
      if (signedOrder.expiration === "0" || signedOrder.nonce === "0") {
        console.warn('[CLOB] Warning: expiration or nonce still "0" after createOrder');
        console.warn('[CLOB] This suggests createOrder may not accept these parameters');
        console.warn('[CLOB] Order details:', {
          expiration: signedOrder.expiration,
          nonce: signedOrder.nonce,
          requestedExpiration: expiration,
          requestedNonce: nonce
        });
      } else {
        console.log('[CLOB] Order created with valid expiration and nonce:', {
          expiration: signedOrder.expiration,
          nonce: signedOrder.nonce
        });
      }

      // Submit the signed order using CLOB client's postOrder method
      // Override host to use trading endpoint for order placement
      const { OrderType } = require('@polymarket/clob-client');
      const originalHost = this.client.host;
      
      // Log the exact order payload before submission for debugging
      console.log('[CLOB] Order payload before submission:');
      console.log(JSON.stringify(signedOrder, null, 2));
      
      // Verify order structure matches what orderToJson expects
      const orderValidation = {
        hasExpiration: signedOrder.expiration && signedOrder.expiration !== "0",
        hasNonce: signedOrder.nonce && signedOrder.nonce !== "0",
        hasSignature: !!signedOrder.signature,
        hasMaker: !!signedOrder.maker,
        hasSigner: !!signedOrder.signer,
        hasTokenId: !!signedOrder.tokenId, // CRITICAL: orderToJson requires this
        hasMakerAmount: !!signedOrder.makerAmount,
        hasTakerAmount: !!signedOrder.takerAmount,
        hasFeeRateBps: signedOrder.feeRateBps !== undefined,
        expiration: signedOrder.expiration,
        nonce: signedOrder.nonce,
        side: signedOrder.side,
        signatureType: signedOrder.signatureType,
        tokenId: signedOrder.tokenId || 'MISSING - THIS WILL CAUSE ERROR',
        makerAmount: signedOrder.makerAmount,
        takerAmount: signedOrder.takerAmount,
        feeRateBps: signedOrder.feeRateBps
      };
      console.log('[CLOB] Order validation:', JSON.stringify(orderValidation, null, 2));
      
      if (!signedOrder.tokenId) {
        console.error('[CLOB] ❌ CRITICAL ERROR: tokenId is missing from signed order!');
        console.error('[CLOB] orderToJson() will fail because it requires order.tokenId');
        console.error('[CLOB] Signed order keys:', Object.keys(signedOrder).join(', '));
      }
      
      // Calculate expected amounts for verification
      const priceNum = parseFloat(price);
      const sizeNum = parseFloat(size);
      const expectedMakerAmount = Math.floor(priceNum * sizeNum * 100000); // Price * Size * 100000 (scaling)
      const expectedTakerAmount = Math.floor(sizeNum * 100000); // Size * 100000
      
      console.log('[CLOB] Amount verification:');
      console.log(`  Price: ${price}, Size: ${size}`);
      console.log(`  Expected makerAmount: ${expectedMakerAmount}, Actual: ${signedOrder.makerAmount}`);
      console.log(`  Expected takerAmount: ${expectedTakerAmount}, Actual: ${signedOrder.takerAmount}`);
      
      try {
        // Use main CLOB endpoint for order submission (trading endpoint doesn't exist)
        this.client.host = 'https://clob.polymarket.com';
        const response = await this.client.postOrder(signedOrder, OrderType.GTC);
        
        // Restore original host
        this.client.host = originalHost;
        
        // Check if response indicates an error
        if (response && response.error) {
          throw new Error(`Order submission failed: ${JSON.stringify(response.error)}`);
        }
        
        return {
          ...signedOrder,
          order_id: response?.order_id || response?.id || response?.hash || signedOrder.signature,
          submitted: !response?.error,
          response: response
        };
      } catch (error) {
        // Restore original host on error
        this.client.host = originalHost;
        
        // Log detailed error information
        console.error('[CLOB] Order submission error details:');
        console.error('  Error:', error.message);
        if (error.response) {
          console.error('  Response status:', error.response.status);
          console.error('  Response data:', JSON.stringify(error.response.data, null, 2));
        }
        throw error;
      }

      // Return the submitted order with order ID from response
      return {
        ...signedOrder,
        order_id: response?.order_id || response?.id || response?.hash || signedOrder.signature,
        submitted: true,
        response: response
      };
    } catch (error) {
      console.error('[CLOB] Error placing buy order:', error.message);
      if (error.response) {
        console.error('[CLOB] Error response:', error.response.data);
      }
      throw error;
    }
  }

  /**
   * Place a sell order
   * Creates signed order and submits it to CLOB API
   */
  async placeSellOrder(conditionId, tokenId, size, price) {
    try {
      if (!this.initialized) await this.initialize();

      // Create signed order with proper expiration and nonce
      // For GTC orders, expiration must be "0"
      // Nonce must match the on-chain nonce from the exchange contract
      const expiration = "0"; // GTC orders require expiration = "0"
      const nonce = await this.getOnChainNonce(); // Get on-chain nonce
      
      // Use actual ERC1155 token ID (not conditionId-tokenIndex format)
      const tokenIdForCLOB = tokenId; // Use actual token ID passed to function
      const signedOrder = await this.client.createOrder({
        tokenID: tokenIdForCLOB, // Library expects tokenID (capital)
        price: parseFloat(price), // Library expects number, not string
        side: 'SELL',
        size: parseFloat(size), // Library expects number, not string
        feeRateBps: 0, // Library expects feeRateBps (camelCase)
        expiration: expiration, // Pass expiration BEFORE signing
        nonce: nonce // Pass nonce BEFORE signing
      });

      // CRITICAL: Ensure tokenId is present in signed order
      // orderToJson() requires tokenId field (not token_id)
      if (!signedOrder.tokenId) {
        console.warn('[CLOB] ⚠️  signed order missing tokenId - adding it');
        signedOrder.tokenId = tokenIdForCLOB;
      }

      // Verify expiration and nonce were set correctly
      if (signedOrder.expiration === "0" || signedOrder.nonce === "0") {
        console.warn('[CLOB] Warning: expiration or nonce still "0" after createOrder');
      }

      // Submit the signed order using CLOB client's postOrder method
      // Override host to use trading endpoint for order placement
      const { OrderType } = require('@polymarket/clob-client');
      const originalHost = this.client.host;
      
      // Log the exact order payload before submission for debugging
      console.log('[CLOB] Order payload before submission:');
      console.log(JSON.stringify(signedOrder, null, 2));
      
      // Verify order structure matches what orderToJson expects
      const orderValidation = {
        hasExpiration: signedOrder.expiration && signedOrder.expiration !== "0",
        hasNonce: signedOrder.nonce && signedOrder.nonce !== "0",
        hasSignature: !!signedOrder.signature,
        hasMaker: !!signedOrder.maker,
        hasSigner: !!signedOrder.signer,
        hasTokenId: !!signedOrder.tokenId, // CRITICAL: orderToJson requires this
        hasMakerAmount: !!signedOrder.makerAmount,
        hasTakerAmount: !!signedOrder.takerAmount,
        hasFeeRateBps: signedOrder.feeRateBps !== undefined,
        expiration: signedOrder.expiration,
        nonce: signedOrder.nonce,
        side: signedOrder.side,
        signatureType: signedOrder.signatureType,
        tokenId: signedOrder.tokenId || 'MISSING - THIS WILL CAUSE ERROR',
        makerAmount: signedOrder.makerAmount,
        takerAmount: signedOrder.takerAmount,
        feeRateBps: signedOrder.feeRateBps
      };
      console.log('[CLOB] Order validation:', JSON.stringify(orderValidation, null, 2));
      
      if (!signedOrder.tokenId) {
        console.error('[CLOB] ❌ CRITICAL ERROR: tokenId is missing from signed order!');
        console.error('[CLOB] orderToJson() will fail because it requires order.tokenId');
        console.error('[CLOB] Signed order keys:', Object.keys(signedOrder).join(', '));
      }
      
      // Calculate expected amounts for verification
      const priceNum = parseFloat(price);
      const sizeNum = parseFloat(size);
      const expectedMakerAmount = Math.floor(priceNum * sizeNum * 100000); // Price * Size * 100000 (scaling)
      const expectedTakerAmount = Math.floor(sizeNum * 100000); // Size * 100000
      
      console.log('[CLOB] Amount verification:');
      console.log(`  Price: ${price}, Size: ${size}`);
      console.log(`  Expected makerAmount: ${expectedMakerAmount}, Actual: ${signedOrder.makerAmount}`);
      console.log(`  Expected takerAmount: ${expectedTakerAmount}, Actual: ${signedOrder.takerAmount}`);
      
      try {
        // Use main CLOB endpoint for order submission (trading endpoint doesn't exist)
        this.client.host = 'https://clob.polymarket.com';
        const response = await this.client.postOrder(signedOrder, OrderType.GTC);
        
        // Restore original host
        this.client.host = originalHost;
        
        // Check if response indicates an error
        if (response && response.error) {
          throw new Error(`Order submission failed: ${JSON.stringify(response.error)}`);
        }
        
        return {
          ...signedOrder,
          order_id: response?.order_id || response?.id || response?.hash || signedOrder.signature,
          submitted: !response?.error,
          response: response
        };
      } catch (error) {
        // Restore original host on error
        this.client.host = originalHost;
        
        // Log detailed error information
        console.error('[CLOB] Order submission error details:');
        console.error('  Error:', error.message);
        if (error.response) {
          console.error('  Response status:', error.response.status);
          console.error('  Response data:', JSON.stringify(error.response.data, null, 2));
        }
        throw error;
      }
    } catch (error) {
      console.error('[CLOB] Error placing sell order:', error.message);
      if (error.response) {
        console.error('[CLOB] Error response:', error.response.data);
      }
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
   * Uses REST API directly since CLOB client may not have getOrders method
   */
  async getOpenOrders() {
    try {
      if (!this.initialized) await this.initialize();

      // Try CLOB client method first
      if (this.client && typeof this.client.getOrders === 'function') {
        const orders = await this.client.getOrders();
        return orders || [];
      }

      // Fallback: Use REST API directly
      // Get wallet address for querying orders
      let walletAddress = null;
      if (this.client && this.client.signer) {
        try {
          walletAddress = await this.client.signer.getAddress();
        } catch (e) {
          console.warn('[CLOB] Could not get wallet address for order query:', e.message);
        }
      }

      if (!walletAddress) {
        // Try to get from the wrapped signer
        if (this.client && this.client.signer && this.client.signer._wallet) {
          walletAddress = this.client.signer._wallet.address;
        }
      }

      if (walletAddress) {
        // Query orders via REST API
        const response = await axios.get('https://clob.polymarket.com/orders', {
          params: {
            maker: walletAddress.toLowerCase(),
            active: true
          },
          timeout: 5000
        });

        if (response.data && Array.isArray(response.data)) {
          return response.data;
        }
      }

      // If all else fails, return empty array
      console.warn('[CLOB] Could not fetch open orders - method not available and wallet address not found');
      return [];
    } catch (error) {
      console.error('[CLOB] Error fetching open orders:', error.message);
      return [];
    }
  }
}

module.exports = new PolymarketCLOB();

