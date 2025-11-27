/**
 * Test Market Discovery WITHOUT Private Key
 * This tests market discovery which doesn't require a private key
 */

const { findAllBTCMarkets, parseStrikePrice, parseMarketPeriod, calculateTimeRemaining, extractTokenIds } = require('./src/polymarket/market_monitor');

async function testMarketDiscovery() {
  console.log('=== BTC Market Discovery Test (No Private Key Required) ===\n');

  try {
    // Test 1: Find all BTC markets
    console.log('1. Finding all BTC markets...');
    const markets = await findAllBTCMarkets();
    console.log(`   ✓ Found ${markets.length} BTC markets\n`);

    if (markets.length === 0) {
      console.warn('   ⚠️  No markets found. Check API connection.');
      return;
    }

    // Test 2: Display market information (no private key needed)
    console.log('2. Market Information (first 10 markets):\n');
    const sampleMarkets = markets.slice(0, 10);
    
    for (let i = 0; i < sampleMarkets.length; i++) {
      const market = sampleMarkets[i];
      console.log(`   Market ${i + 1}:`);
      console.log(`     Question: ${market.question || market.title}`);
      console.log(`     Market ID: ${market.condition_id || market.id}`);
      console.log(`     Slug: ${market.slug || 'N/A'}`);
      console.log(`     Active: ${market.active !== false ? 'Yes' : 'No'}`);
      
      // Parse strike price
      const strikePrice = parseStrikePrice(market.question || market.title);
      if (strikePrice) {
        console.log(`     Strike Price: $${strikePrice.toLocaleString()}`);
      }
      
      // Parse period
      const period = parseMarketPeriod(
        market.question || market.title,
        market.start_date_iso || market.startDate,
        market.end_date_iso || market.endDate
      );
      if (period) {
        console.log(`     Period: ${period}`);
      }
      
      // Calculate time remaining
      const timeRemaining = calculateTimeRemaining(market.end_date_iso || market.endDate);
      if (timeRemaining) {
        if (timeRemaining.expired) {
          console.log(`     Status: EXPIRED`);
        } else {
          console.log(`     Time Remaining: ${timeRemaining.formatted}`);
        }
      }
      
      // Extract token IDs
      const tokenIds = extractTokenIds(market);
      console.log(`     Token IDs - UP: ${tokenIds.upTokenId}, DOWN: ${tokenIds.downTokenId}`);
      
      // Market stats
      console.log(`     Liquidity: $${(market.liquidity || 0).toLocaleString()}`);
      console.log(`     Volume: $${(market.volume || 0).toLocaleString()}`);
      console.log('');
    }

    // Summary
    console.log('\n=== Summary ===');
    console.log(`   Total BTC markets found: ${markets.length}`);
    
    const activeMarkets = markets.filter(m => m.active !== false);
    console.log(`   Active markets: ${activeMarkets.length}`);
    
    const marketsWithStrike = markets.filter(m => {
      const strike = parseStrikePrice(m.question || m.title);
      return strike !== null;
    });
    console.log(`   Markets with strike price: ${marketsWithStrike.length}`);
    
    const liveMarkets = markets.filter(m => {
      const timeRemaining = calculateTimeRemaining(m.end_date_iso || m.endDate);
      return timeRemaining && !timeRemaining.expired;
    });
    console.log(`   Live markets (not expired): ${liveMarkets.length}`);
    
    console.log('\n   ✅ Market discovery works without private key!');
    console.log('   ⚠️  To get orderbook data and live odds, you need to set PRIVATE_KEY');
    console.log('   📝 See PRIVATE_KEY_SETUP.md for instructions\n');

  } catch (error) {
    console.error('\n✗ Test failed with error:', error.message);
    console.error(error.stack);
  }
}

// Run tests
if (require.main === module) {
  testMarketDiscovery().then(() => {
    console.log('Test completed.');
    process.exit(0);
  }).catch(error => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { testMarketDiscovery };

