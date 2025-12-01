#!/usr/bin/env node
/**
 * Test order placement to debug why orders aren't appearing on PolyMarket
 */

const clob = require('../src/polymarket/clob');
const { findMarketsByTimeframe, getMarketData } = require('../src/polymarket/market_monitor');
const { getConfig } = require('../src/utils/config');

// Track nonce for sequential ordering
let nonceCounter = 0;

async function testOrderPlacement() {
  console.log('\n═══════════════════════════════════════════════════════════════════════');
  console.log('  ORDER PLACEMENT TEST');
  console.log('═══════════════════════════════════════════════════════════════════════\n');

  try {
    // 1. Initialize CLOB
    console.log('1. Initializing CLOB client...');
    await clob.initialize();
    console.log('   ✅ CLOB initialized\n');

    // 2. Get wallet address
    let walletAddress = null;
    if (clob.client && clob.client.signer) {
      try {
        walletAddress = await clob.client.signer.getAddress();
        console.log(`2. Wallet Address: ${walletAddress}\n`);
      } catch (e) {
        console.log(`   ⚠️  Could not get wallet address: ${e.message}\n`);
      }
    }

    // 3. Find a current market using same method as test_run_bot.js
    console.log('3. Finding current BTC-15m market...');
    const markets = await findMarketsByTimeframe('15m');
    
    if (!markets || markets.length === 0) {
      console.log('   ❌ No 15m markets found\n');
      return;
    }
    
    const market = markets[0];
    console.log(`   ✅ Found market: ${market.question || market.title || market.slug}`);
    console.log(`   Market ID: ${market.id || market.condition_id || market.conditionId}`);
    console.log(`   Slug: ${market.slug}`);
    if (market.end_date_iso || market.endDate) {
      const endTime = new Date(market.end_date_iso || market.endDate);
      const timeRemaining = Math.max(0, endTime.getTime() - Date.now());
      const minutes = Math.floor(timeRemaining / 60000);
      console.log(`   Time Remaining: ${minutes} minutes`);
    }
    console.log('');

    // 4. Get comprehensive market data with token IDs (same as test_run_bot.js)
    console.log('4. Getting comprehensive market data with token IDs...');
    const marketData = await getMarketData(market);
    
    if (!marketData) {
      console.log('   ❌ Could not fetch market data\n');
      return;
    }
    
    const upTokenId = marketData.upTokenId;
    const downTokenId = marketData.downTokenId;
    const upTokenIndex = marketData.upTokenIndex || 0;
    const downTokenIndex = marketData.downTokenIndex || 1;
    const marketId = marketData.marketId || market.id || market.condition_id || market.conditionId;
    
    if (upTokenId && downTokenId) {
      console.log(`   ✅ Found token IDs: UP=${upTokenId.substring(0, 20)}..., DOWN=${downTokenId.substring(0, 20)}...`);
      console.log(`   Token indices: UP=${upTokenIndex}, DOWN=${downTokenIndex}\n`);
    } else {
      console.log(`   ❌ Token IDs not found in market data\n`);
      return;
    }

    // 5. Get orderbook using actual token ID
    console.log('5. Getting orderbook using token ID...');
    const orderbookUp = await clob.getOrderbookByTokenId(upTokenId);
    
    if (!orderbookUp || !orderbookUp.asks || orderbookUp.asks.length === 0) {
      console.log('   ⚠️  No orderbook available - market may have no liquidity or be expired');
      console.log('   This is normal for markets with low liquidity or near expiration.\n');
      console.log('   ⚠️  Cannot place test order without orderbook data.');
      console.log('   Try again with a market that has more time remaining.\n');
      return;
    }
    
    const bestAsk = orderbookUp.asks[0];
    console.log(`   ✅ Best ask: ${bestAsk.price} (size: ${bestAsk.size})\n`);

    // 6. Prepare order parameters
    // Use actual ERC1155 token ID for CLOB API (same format as orderbook query)
    // The orderbook query uses upTokenId successfully, so orders should too
    const tokenIdForCLOB = upTokenId; // Use actual ERC1155 token ID
    const price = bestAsk.price;
    const minSize = 5.0; // Minimum order size: 5 tokens (not USD)
    const betSizeUSD = 2.0; // Target bet size: $2
    const size = Math.max(minSize, betSizeUSD / price); // Use minimum of 5 tokens or $2 worth
    const finalBetSize = price * size;

    // CRITICAL: The library expects tokenID (capital ID) in userOrder
    // This gets converted to tokenId in the signed order
    const orderParams = {
      tokenID: tokenIdForCLOB, // Use actual ERC1155 token ID - library expects tokenID (capital)
      price: parseFloat(price), // Library expects number, not string
      side: 'BUY',
      size: parseFloat(size), // Library expects number, not string
      feeRateBps: 0 // Library expects feeRateBps (camelCase), not fee_rate_bps
    };

    console.log('6. Order Parameters:');
    console.log(JSON.stringify(orderParams, null, 2));
    console.log(`   Bet Size: $${betSizeUSD.toFixed(4)}`);
    console.log(`   Market: ${market.question || market.title}`);
    console.log(`   Time Remaining: ${Math.floor((new Date(market.end_date_iso || market.endDate).getTime() - Date.now()) / 60000)} minutes\n`);

    // 7. Place order (sign and submit)
    console.log('7. Placing order...');
    console.log('   ⚠️  This will place a REAL order on PolyMarket!\n');
    
    // Step 1: Create signed order with proper expiration and nonce
    console.log('   Step 1: Creating signed order...');
    
    // Set expiration and nonce BEFORE signing
    // For GTC (Good Till Cancel) orders, expiration must be "0"
    // Nonce must match the on-chain nonce from the exchange contract
    const expiration = "0"; // GTC orders require expiration = "0"
    
    // Get on-chain nonce from exchange contract
    const { ethers } = require('ethers');
    const { getContracts } = require('@polymarket/order-utils');
    const provider = new ethers.JsonRpcProvider('https://polygon-rpc.com/');
    const contracts = getContracts(137);
    const EXCHANGE_ABI = [{constant:true,inputs:[{name:'maker',type:'address'}],name:'nonces',outputs:[{name:'',type:'uint256'}],type:'function'}];
    const exchangeContract = new ethers.Contract(contracts.Exchange, EXCHANGE_ABI, provider);
    const makerAddress = await clob.client.signer.getAddress();
    const onChainNonce = await exchangeContract.nonces(makerAddress);
    const nonce = onChainNonce.toString(); // Use on-chain nonce (must match exactly)
    
    orderParams.expiration = expiration;
    orderParams.nonce = nonce;
    
    console.log(`   Expiration: ${expiration} (GTC order - Good Till Cancel)`);
    console.log(`   On-chain nonce: ${onChainNonce.toString()}`);
    console.log(`   Using nonce: ${nonce}\n`);
    
    const signedOrder = await clob.client.createOrder(orderParams);
    console.log('   ✅ Order signed\n');
    
    // Verify expiration and nonce
    // For GTC orders, expiration should be "0" (which is valid)
    if (signedOrder.expiration !== "0" && signedOrder.expiration !== expiration) {
      console.warn('   ⚠️  Warning: expiration mismatch');
      console.warn(`   Requested expiration: ${expiration}, got: ${signedOrder.expiration}`);
    } else {
      console.log(`   ✅ Order has valid expiration: ${signedOrder.expiration} (GTC)`);
    }
    
    if (signedOrder.nonce !== nonce) {
      console.warn(`   ⚠️  Warning: nonce mismatch`);
      console.warn(`   Requested nonce: ${nonce}, got: ${signedOrder.nonce}`);
    } else {
      console.log(`   ✅ Order has valid nonce: ${signedOrder.nonce}`);
    }
    
    // Step 2: Ensure tokenId is present (orderToJson requires it)
    // The OrderBuilder uses token_id for signing but may not include tokenId in returned object
    // We need to add it - it should match what was used during signing
    if (!signedOrder.tokenId) {
      console.log('   ⚠️  Adding tokenId to signed order (required by orderToJson)...');
      // Use the tokenId from orderParams - this should match what was signed via token_id
      signedOrder.tokenId = orderParams.tokenId || orderParams.token_id;
      console.log(`   ✅ Added tokenId: ${signedOrder.tokenId}`);
      console.log('   Note: tokenId is metadata for orderToJson, not part of signature');
    } else {
      console.log(`   ✅ Order has tokenId: ${signedOrder.tokenId}`);
    }
    
    // Log full order structure for debugging
    console.log('\n   📋 Signed order structure:');
    console.log('   ', JSON.stringify(signedOrder, null, 2));
    
    // Step 3: Submit order using CLOB client's postOrder method (uses private key for auth)
    // postOrder signature: postOrder(order, orderType = OrderType.GTC, optionalParams)
    console.log('\n   Step 2: Submitting order using CLOB client postOrder...');
    const { OrderType } = require('@polymarket/clob-client');
    let order;
    try {
      // Use the regular endpoint - API credentials handle authentication
      // The trading endpoint (trading.clob.polymarket.com) doesn't resolve
      // Orders should be submitted to the same endpoint as other operations
      console.log('   Using endpoint:', clob.client.host);
      console.log('   API credentials:', clob.client.creds ? 'Present' : 'Missing');
      
      const response = await clob.client.postOrder(signedOrder, OrderType.GTC);
      
      console.log('\n   📋 Raw postOrder response:');
      console.log('   ', JSON.stringify(response, null, 2));
      console.log('');
      
      // Check if response indicates an error
      if (response && response.error) {
        console.error(`   ❌ Order submission returned error:`, JSON.stringify(response.error, null, 2));
        console.log('\n   ⚠️  Order was signed but NOT submitted due to error');
        console.log('   Signed order:', JSON.stringify(signedOrder, null, 2));
        return;
      }
      
      // Extract order ID from response
      const orderId = response?.order_id || response?.id || response?.hash || 
                     response?.orderId || response?.orderHash ||
                     signedOrder.signature;
      
      order = {
        ...signedOrder,
        order_id: orderId,
        submitted: !response?.error,
        response: response
      };
      
      if (!response?.error) {
        console.log(`   ✅ Order submitted successfully`);
        console.log(`   Order ID: ${orderId}\n`);
      } else {
        console.log(`   ⚠️  Order submission may have failed - check response above\n`);
      }
    } catch (error) {
      console.error(`   ❌ Order submission failed: ${error.message}`);
      if (error.response) {
        console.error(`   Error response:`, JSON.stringify(error.response.data, null, 2));
      }
      if (error.stack) {
        console.error(`   Stack:`, error.stack.substring(0, 500));
      }
      console.log('\n   ⚠️  Order was signed but not submitted to exchange');
      console.log('   Signed order:', JSON.stringify(signedOrder, null, 2));
      return;
    }

    console.log('\n8. Order Response:');
    console.log('   Full response:', JSON.stringify(order, null, 2));
    console.log('\n   Response keys:', Object.keys(order || {}));
    
    // Try to extract order ID
    const orderId = order?.order_id || order?.id || order?.hash || order?.orderId || 
                   order?.orderHash || order?.signature || order?.sig || order?.txHash ||
                   order?.transaction_hash || (order?.meta && order.meta.orderId) ||
                   (order?.data && order.data.order_id);
    
    console.log('\n9. Extracted Order ID:', orderId || 'NOT FOUND');
    
    if (!orderId) {
      console.log('\n   ⚠️  WARNING: Could not find order ID in response!');
      console.log('   This suggests the order may not have been placed successfully.');
      console.log('   Possible reasons:');
      console.log('   - Order was rejected (insufficient balance, invalid parameters)');
      console.log('   - Market has no liquidity');
      console.log('   - Market is about to expire');
      console.log('   - Order response format changed');
    }

    // 10. Wait and check open orders
    console.log('\n10. Waiting 3 seconds, then checking open orders...');
    await new Promise(resolve => setTimeout(resolve, 3000));
    
    // Try multiple methods to get orders
    console.log('   Checking open orders via CLOB client...');
    let openOrders = [];
    
    // Method 1: Use CLOB client's getOpenOrders if available
    if (clob.client && typeof clob.client.getOpenOrders === 'function') {
      try {
        openOrders = await clob.client.getOpenOrders();
        console.log(`   ✅ Found ${openOrders.length} orders via client.getOpenOrders()`);
      } catch (error) {
        console.log(`   ⚠️  client.getOpenOrders() failed: ${error.message}`);
      }
    }
    
    // Method 2: Use our getOpenOrders wrapper
    if (openOrders.length === 0) {
      try {
        openOrders = await clob.getOpenOrders();
        console.log(`   ✅ Found ${openOrders.length} orders via clob.getOpenOrders()`);
      } catch (error) {
        console.log(`   ⚠️  clob.getOpenOrders() failed: ${error.message}`);
      }
    }
    
    if (openOrders.length > 0) {
      console.log('\n   Recent orders:');
      openOrders.slice(0, 5).forEach((o, idx) => {
        console.log(`   ${idx + 1}. Order ID: ${o.order_id || o.id || o.hash || 'N/A'}`);
        console.log(`      Token: ${o.token_id || o.asset_id || 'N/A'}`);
        console.log(`      Side: ${o.side || 'N/A'}, Size: ${o.size || o.makerAmount || 'N/A'}, Price: ${o.price || 'N/A'}`);
        if (o.created_at || o.createdAt) console.log(`      Created: ${o.created_at || o.createdAt}`);
        if (o.status) console.log(`      Status: ${o.status}`);
      });
      
      // Check if our order is there
      const ourOrder = openOrders.find(o => {
        const oTokenId = o.token_id || o.asset_id;
        const oSize = parseFloat(o.size || o.makerAmount || 0);
        const oPrice = parseFloat(o.price || 0);
        return (
          (oTokenId === tokenIdForCLOB || oTokenId === order.order_id) &&
          Math.abs(oSize - size) < 0.01 &&
          Math.abs(oPrice - price) < 0.01
        );
      });
      
      if (ourOrder) {
        console.log(`\n   ✅ Found our order! Order ID: ${ourOrder.order_id || ourOrder.id || ourOrder.hash}`);
        console.log(`   Status: ${ourOrder.status || 'active'}`);
      } else {
        console.log(`\n   ⚠️  Our order not found in open orders list`);
        console.log(`   This could mean:`);
        console.log(`   - Order was filled immediately`);
        console.log(`   - Order is pending confirmation`);
        console.log(`   - Order query is not finding it yet`);
      }
    } else {
      console.log(`   ⚠️  No open orders found`);
      console.log(`   This could mean:`);
      console.log(`   - Order was filled immediately`);
      console.log(`   - Order query endpoint is not working`);
      console.log(`   - Check your PolyMarket account manually`);
    }

    // 11. Generate links
    console.log('\n11. Transaction Links:');
    const polymarketLink = market.slug 
      ? `https://polymarket.com/event/${market.slug}`
      : `https://polymarket.com/event/${market.id}`;
    console.log(`   PolyMarket: ${polymarketLink}`);
    
    if (orderId && orderId.startsWith('0x')) {
      console.log(`   Polygon Explorer: https://polygonscan.com/tx/${orderId}`);
    }

    console.log('\n═══════════════════════════════════════════════════════════════════════');
    console.log('  SUMMARY');
    console.log('═══════════════════════════════════════════════════════════════════════\n');
    
    if (orderId) {
      console.log('✅ Order appears to have been placed');
      console.log(`   Order ID: ${orderId}`);
      console.log(`   Check your PolyMarket account: ${polymarketLink}`);
    } else {
      console.log('❌ Order ID not found - order may not have been placed');
      console.log('   Check the order response above for details');
      console.log('   Verify your wallet has sufficient balance');
      console.log('   Check PolyMarket account manually');
    }

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    console.error('Stack:', error.stack);
  }
}

if (require.main === module) {
  testOrderPlacement().catch(error => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { testOrderPlacement };

