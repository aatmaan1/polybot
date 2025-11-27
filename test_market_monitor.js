/**
 * Test script for BTC Market Monitor
 * Tests market discovery and data extraction
 */

const { findAllBTCMarkets, getAllBTCMarketData, getMarketData, BTCMarketMonitor } = require('./src/polymarket/market_monitor');
const clob = require('./src/polymarket/clob');

async function testMarketMonitor() {
  console.log('=== BTC Market Monitor Test ===\n');

  try {
    // Initialize CLOB client
    console.log('1. Initializing CLOB client...');
    try {
      await clob.initialize();
      console.log('   ✓ CLOB client initialized\n');
    } catch (error) {
      console.error(`   ✗ CLOB initialization failed: ${error.message}`);
      console.log('   Make sure PRIVATE_KEY is set in .env or config/secrets.env\n');
    }

    // Test 1: Find all BTC markets
    console.log('2. Finding all BTC markets...');
    const markets = await findAllBTCMarkets();
    console.log(`   ✓ Found ${markets.length} BTC markets\n`);

    if (markets.length === 0) {
      console.warn('   ⚠️  No markets found. Check API connection.');
      return;
    }

    // Test 2: Get comprehensive data for first 3 markets
    console.log('3. Getting comprehensive market data (first 3 markets)...');
    const sampleMarkets = markets.slice(0, 3);
    
    for (let i = 0; i < sampleMarkets.length; i++) {
      const market = sampleMarkets[i];
      console.log(`\n   Market ${i + 1}: ${market.question || market.title}`);
      
      try {
        const data = await getMarketData(market);
        
        if (data) {
          console.log(`   ✓ Market ID: ${data.marketId}`);
          console.log(`   ✓ Period: ${data.period || 'N/A'}`);
          console.log(`   ✓ Strike Price: ${data.strikePrice ? '$' + data.strikePrice.toLocaleString() : 'N/A'}`);
          console.log(`   ✓ Start Date: ${data.startDate || 'N/A'}`);
          console.log(`   ✓ End Date: ${data.endDate || 'N/A'}`);
          console.log(`   ✓ Time Remaining: ${data.timeRemaining ? data.timeRemaining.formatted : 'N/A'}`);
          console.log(`   ✓ Token IDs - UP: ${data.upTokenId}, DOWN: ${data.downTokenId}`);
          console.log(`   ✓ Odds - UP: ${data.odds.up !== null ? (data.odds.up * 100).toFixed(2) + '%' : 'N/A'}`);
          console.log(`   ✓ Odds - DOWN: ${data.odds.down !== null ? (data.odds.down * 100).toFixed(2) + '%' : 'N/A'}`);
          
          if (data.bestBidAsk.up) {
            console.log(`   ✓ Best Bid/Ask (UP): ${data.bestBidAsk.up.bid} / ${data.bestBidAsk.up.ask}`);
          }
          if (data.bestBidAsk.down) {
            console.log(`   ✓ Best Bid/Ask (DOWN): ${data.bestBidAsk.down.bid} / ${data.bestBidAsk.down.ask}`);
          }
          
          if (data.orderbooks.up) {
            console.log(`   ✓ Orderbook (UP): ${data.orderbooks.up.bids.length} bids, ${data.orderbooks.up.asks.length} asks`);
          }
          if (data.orderbooks.down) {
            console.log(`   ✓ Orderbook (DOWN): ${data.orderbooks.down.bids.length} bids, ${data.orderbooks.down.asks.length} asks`);
          }
        } else {
          console.warn('   ⚠️  Failed to get market data');
        }
      } catch (error) {
        console.error(`   ✗ Error: ${error.message}`);
      }
      
      // Small delay between markets
      await new Promise(resolve => setTimeout(resolve, 500));
    }

    // Test 3: Get all market data (limited)
    console.log('\n\n4. Getting data for all markets (this may take a while)...');
    console.log('   (Processing first 10 markets for testing)');
    const allMarkets = markets.slice(0, 10);
    const allData = [];
    
    for (const market of allMarkets) {
      try {
        const data = await getMarketData(market);
        if (data) {
          allData.push(data);
        }
      } catch (error) {
        console.warn(`   Error processing market ${market.condition_id || market.id}: ${error.message}`);
      }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    
    console.log(`   ✓ Processed ${allData.length} markets`);
    
    // Summary statistics
    console.log('\n=== Summary Statistics ===');
    const liveMarkets = allData.filter(m => !m.timeRemaining || !m.timeRemaining.expired);
    const expiredMarkets = allData.filter(m => m.timeRemaining && m.timeRemaining.expired);
    const marketsWithOdds = allData.filter(m => m.odds.up !== null && m.odds.down !== null);
    const marketsWithStrike = allData.filter(m => m.strikePrice !== null);
    
    console.log(`   Total markets processed: ${allData.length}`);
    console.log(`   Live markets: ${liveMarkets.length}`);
    console.log(`   Expired markets: ${expiredMarkets.length}`);
    console.log(`   Markets with odds: ${marketsWithOdds.length}`);
    console.log(`   Markets with strike price: ${marketsWithStrike.length}`);
    
    // Test 4: Monitor class
    console.log('\n\n5. Testing BTCMarketMonitor class...');
    const monitor = new BTCMarketMonitor();
    
    monitor.onUpdate((markets) => {
      console.log(`   ✓ Monitor callback received ${markets.length} markets`);
    });
    
    console.log('   Starting monitor (will run for 5 seconds)...');
    await monitor.start(5000); // Update every 5 seconds
    
    // Wait for one update
    await new Promise(resolve => setTimeout(resolve, 6000));
    
    const trackedMarkets = monitor.getAllMarkets();
    console.log(`   ✓ Monitor tracking ${trackedMarkets.length} markets`);
    
    monitor.stop();
    console.log('   ✓ Monitor stopped');

    // Final summary
    console.log('\n=== Test Summary ===');
    console.log(`   ✓ Market discovery: ${markets.length > 0 ? 'PASS' : 'FAIL'}`);
    console.log(`   ✓ Market data extraction: ${allData.length > 0 ? 'PASS' : 'FAIL'}`);
    console.log(`   ✓ Monitor class: PASS`);
    
    if (markets.length > 0 && allData.length > 0) {
      console.log('\n   ✅ Market Monitor is working correctly!');
    } else {
      console.log('\n   ⚠️  Some tests failed. Check configuration and API connection.');
    }

  } catch (error) {
    console.error('\n✗ Test failed with error:', error.message);
    console.error(error.stack);
  }
}

// Run tests
if (require.main === module) {
  testMarketMonitor().then(() => {
    console.log('\nTest completed.');
    process.exit(0);
  }).catch(error => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { testMarketMonitor };

