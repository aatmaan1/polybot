/**
 * Module 3 Verification Script
 * Tests Polymarket data retrieval and configuration
 */

const gamma = require('./src/polymarket/gamma');
const clob = require('./src/polymarket/clob');
const { extractUpProbability, getBestBidAsk } = require('./src/polymarket/odds');

async function testModule3() {
  console.log('=== Module 3 Verification Test ===\n');

  try {
    // Test 1: Market Discovery
    console.log('1. Testing Market Discovery...');
    const markets = await gamma.findBTC15mMarkets();
    console.log(`   Found ${markets.length} BTC-15m markets`);
    
    if (markets.length > 0) {
      console.log('   Sample markets:');
      markets.slice(0, 3).forEach((market, i) => {
        console.log(`   ${i + 1}. ${market.question}`);
        console.log(`      ID: ${market.id}, Active: ${market.active}`);
        console.log(`      End Date: ${market.endDate}`);
      });
    } else {
      console.warn('   ⚠️  No markets found - check API connection and filters');
    }

    // Test 2: Current Market Finding
    console.log('\n2. Testing Current Market Finding...');
    const currentMarket = await gamma.findCurrentBTC15mMarket();
    if (currentMarket) {
      console.log(`   ✓ Found current market: ${currentMarket.question}`);
      console.log(`     Market ID: ${currentMarket.id}`);
      console.log(`     Active: ${currentMarket.active}`);
      console.log(`     End Date: ${currentMarket.endDate}`);
    } else {
      console.warn('   ⚠️  No current market found');
      console.log('   Skipping remaining tests...');
      return;
    }

    // Test 3: CLOB Initialization
    console.log('\n3. Testing CLOB Client Initialization...');
    try {
      await clob.initialize();
      console.log('   ✓ CLOB client initialized successfully');
    } catch (error) {
      console.error(`   ✗ CLOB initialization failed: ${error.message}`);
      console.log('   Make sure PRIVATE_KEY is set in config/secrets.env');
      return;
    }

    // Test 4: Orderbook Retrieval (UP token)
    console.log('\n4. Testing Orderbook Retrieval (UP token, tokenId=0)...');
    const orderbookUp = await clob.getOrderbook(currentMarket.id, 0);
    if (orderbookUp) {
      console.log(`   ✓ Orderbook retrieved`);
      console.log(`     Bids: ${orderbookUp.bids.length} levels`);
      console.log(`     Asks: ${orderbookUp.asks.length} levels`);
      
      if (orderbookUp.bids.length > 0) {
        const bestBid = orderbookUp.bids[0];
        console.log(`     Best Bid: ${bestBid.price} @ ${bestBid.size}`);
      }
      
      if (orderbookUp.asks.length > 0) {
        const bestAsk = orderbookUp.asks[0];
        console.log(`     Best Ask: ${bestAsk.price} @ ${bestAsk.size}`);
      }
    } else {
      console.warn('   ⚠️  Failed to retrieve orderbook');
    }

    // Test 5: Best Bid/Ask
    console.log('\n5. Testing Best Bid/Ask Extraction...');
    const bestBidAsk = await clob.getBestBidAsk(currentMarket.id, 0);
    if (bestBidAsk && bestBidAsk.bid && bestBidAsk.ask) {
      console.log(`   ✓ Best Bid: ${bestBidAsk.bid} (size: ${bestBidAsk.bidSize})`);
      console.log(`   ✓ Best Ask: ${bestBidAsk.ask} (size: ${bestBidAsk.askSize})`);
      console.log(`   Spread: ${((bestBidAsk.ask - bestBidAsk.bid) * 100).toFixed(2)}%`);
    } else {
      console.warn('   ⚠️  Failed to get best bid/ask');
    }

    // Test 6: Market Odds (Probability)
    console.log('\n6. Testing Market Odds Extraction...');
    const marketOdds = await clob.getMarketOdds(currentMarket.id, 0);
    if (marketOdds !== null && marketOdds !== undefined) {
      console.log(`   ✓ Market Odds (UP probability): ${(marketOdds * 100).toFixed(2)}%`);
      console.log(`   ✓ Market Odds (DOWN probability): ${((1 - marketOdds) * 100).toFixed(2)}%`);
      
      // Validate probability is in valid range
      if (marketOdds >= 0 && marketOdds <= 1) {
        console.log('   ✓ Probability is in valid range (0-1)');
      } else {
        console.warn(`   ⚠️  Probability out of range: ${marketOdds}`);
      }
    } else {
      console.warn('   ⚠️  Failed to extract market odds');
    }

    // Test 7: Orderbook Retrieval (DOWN token)
    console.log('\n7. Testing Orderbook Retrieval (DOWN token, tokenId=1)...');
    const orderbookDown = await clob.getOrderbook(currentMarket.id, 1);
    if (orderbookDown) {
      console.log(`   ✓ Orderbook retrieved for DOWN token`);
      console.log(`     Bids: ${orderbookDown.bids.length} levels`);
      console.log(`     Asks: ${orderbookDown.asks.length} levels`);
      
      if (orderbookDown.bids.length > 0 && orderbookDown.asks.length > 0) {
        const bestBidDown = orderbookDown.bids[0];
        const bestAskDown = orderbookDown.asks[0];
        const midPriceDown = (bestBidDown.price + bestAskDown.price) / 2;
        console.log(`     Mid Price (DOWN): ${(midPriceDown * 100).toFixed(2)}%`);
        
        // Verify UP + DOWN probabilities sum to ~1.0
        if (marketOdds !== null) {
          const sum = marketOdds + midPriceDown;
          console.log(`     UP + DOWN sum: ${sum.toFixed(4)} (should be ~1.0)`);
          if (Math.abs(sum - 1.0) < 0.01) {
            console.log('   ✓ Probabilities sum correctly');
          } else {
            console.warn(`   ⚠️  Probabilities don't sum to 1.0 (difference: ${Math.abs(sum - 1.0).toFixed(4)})`);
          }
        }
      }
    } else {
      console.warn('   ⚠️  Failed to retrieve DOWN token orderbook');
    }

    // Summary
    console.log('\n=== Test Summary ===');
    const tests = [
      { name: 'Market Discovery', passed: markets.length > 0 },
      { name: 'Current Market Finding', passed: currentMarket !== null },
      { name: 'CLOB Initialization', passed: true }, // Already checked above
      { name: 'Orderbook Retrieval (UP)', passed: orderbookUp !== null },
      { name: 'Best Bid/Ask', passed: bestBidAsk && bestBidAsk.bid && bestBidAsk.ask },
      { name: 'Market Odds', passed: marketOdds !== null && marketOdds >= 0 && marketOdds <= 1 },
      { name: 'Orderbook Retrieval (DOWN)', passed: orderbookDown !== null }
    ];

    const passed = tests.filter(t => t.passed).length;
    const total = tests.length;
    
    tests.forEach(test => {
      console.log(`   ${test.passed ? '✓' : '✗'} ${test.name}`);
    });
    
    console.log(`\n   Result: ${passed}/${total} tests passed`);
    
    if (passed === total) {
      console.log('\n   ✅ Module 3 is configured correctly!');
    } else {
      console.log('\n   ⚠️  Some tests failed. Please check the configuration.');
    }

  } catch (error) {
    console.error('\n✗ Test failed with error:', error.message);
    console.error(error.stack);
  }
}

// Run tests
if (require.main === module) {
  testModule3().then(() => {
    console.log('\nTest completed.');
    process.exit(0);
  }).catch(error => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { testModule3 };

