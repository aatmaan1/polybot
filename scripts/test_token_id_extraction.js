#!/usr/bin/env node
/**
 * Test token ID extraction and verify with curl
 */

const { findMarketsByTimeframe } = require('../src/polymarket/market_monitor');
const { getMarketData } = require('../src/polymarket/market_monitor');
const { getLiveOddsFromTokenIds } = require('../src/polymarket/odds');
const axios = require('axios');

async function testTokenIdExtraction() {
  console.log('\n═══════════════════════════════════════════════════════════════════════');
  console.log('  TOKEN ID EXTRACTION TEST');
  console.log('═══════════════════════════════════════════════════════════════════════\n');

  try {
    // 1. Find current market using same method as test_run_bot.js
    console.log('1. Finding current BTC-15m market...');
    const markets = await findMarketsByTimeframe('15m');
    
    if (!markets || markets.length === 0) {
      console.log('   ❌ No 15m markets found\n');
      return;
    }
    
    const market = markets[0];
    
    if (!market) {
      console.log('   ❌ No market found\n');
      return;
    }
    
    console.log(`   ✅ Found market: ${market.question || market.title || market.slug}`);
    console.log(`   Market ID: ${market.id || market.condition_id || market.conditionId}`);
    console.log(`   Slug: ${market.slug}\n`);

    // 2. Get comprehensive market data (same as test_run_bot.js)
    console.log('2. Getting comprehensive market data...');
    const marketData = await getMarketData(market);
    
    if (!marketData) {
      console.log('   ❌ Could not fetch market data\n');
      return;
    }
    
    // Extract token IDs from marketData
    const upTokenId = marketData.upTokenId;
    const downTokenId = marketData.downTokenId;
    
    console.log('3. Checking token IDs...');
    
    if (upTokenId && downTokenId) {
      console.log(`   ✅ UP Token ID: ${upTokenId}`);
      console.log(`   ✅ DOWN Token ID: ${downTokenId}`);
      console.log(`   UP Token Index: ${marketData.upTokenIndex}`);
      console.log(`   DOWN Token Index: ${marketData.downTokenIndex}\n`);
    } else {
      console.log('   ❌ Token IDs not found in market data\n');
      return;
    }

    // 4. Test orderbook API with UP token ID
    console.log('4. Testing orderbook API with UP token ID...');
    console.log(`   URL: https://clob.polymarket.com/book?token_id=${upTokenId}\n`);
    
    try {
      const response = await axios.get('https://clob.polymarket.com/book', {
        params: { token_id: upTokenId },
        timeout: 5000
      });
      
      if (response.data && (response.data.bids || response.data.asks)) {
        const bids = response.data.bids || [];
        const asks = response.data.asks || [];
        console.log(`   ✅ Orderbook found!`);
        console.log(`   Bids: ${bids.length} levels`);
        console.log(`   Asks: ${asks.length} levels`);
        
        if (asks.length > 0) {
          const bestAsk = Array.isArray(asks[0]) ? asks[0] : asks[0];
          const price = Array.isArray(bestAsk) ? bestAsk[0] : bestAsk.price;
          const size = Array.isArray(bestAsk) ? bestAsk[1] : bestAsk.size;
          console.log(`   Best Ask: ${price} (size: ${size})\n`);
        }
        
        if (bids.length > 0) {
          const bestBid = Array.isArray(bids[0]) ? bids[0] : bids[0];
          const price = Array.isArray(bestBid) ? bestBid[0] : bestBid.price;
          const size = Array.isArray(bestBid) ? bestBid[1] : bestBid.size;
          console.log(`   Best Bid: ${price} (size: ${size})\n`);
        }
      } else {
        console.log(`   ⚠️  Orderbook exists but is empty (no liquidity)\n`);
      }
    } catch (error) {
      if (error.response && error.response.status === 404) {
        console.log(`   ❌ Orderbook not found (404)`);
        console.log(`   This could mean:`);
        console.log(`   - Market has expired`);
        console.log(`   - Market has no liquidity`);
        console.log(`   - Token ID is incorrect\n`);
      } else {
        console.log(`   ❌ Error: ${error.message}\n`);
      }
    }

    // 5. Generate curl command for manual testing
    console.log('5. Curl command for manual testing:');
    console.log(`   curl "https://clob.polymarket.com/book?token_id=${upTokenId}"\n`);

    // 6. Summary
    console.log('═══════════════════════════════════════════════════════════════════════');
    console.log('  SUMMARY');
    console.log('═══════════════════════════════════════════════════════════════════════\n');
    
    if (upTokenId && downTokenId) {
      console.log('✅ Token IDs successfully extracted and stored in market object');
      console.log(`   UP Token ID: ${upTokenId}`);
      console.log(`   DOWN Token ID: ${downTokenId}`);
      console.log(`\n✅ Market data now contains:`);
      console.log(`   - upTokenId: SET`);
      console.log(`   - downTokenId: SET`);
      console.log(`   - upTokenIndex: ${marketData.upTokenIndex}`);
      console.log(`   - downTokenIndex: ${marketData.downTokenIndex}`);
      console.log(`   - clobTokenIds: ${marketData.clobTokenIds ? `Array(${marketData.clobTokenIds.length})` : 'MISSING'}\n`);
    } else {
      console.log('❌ Token IDs not extracted\n');
    }

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    console.error('Stack:', error.stack);
  }
}

if (require.main === module) {
  testTokenIdExtraction().catch(error => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { testTokenIdExtraction };

