/**
 * Test script to get live odds from a market using token IDs
 * 
 * Usage:
 *   node test_live_odds.js <market-slug>
 * 
 * Example:
 *   node test_live_odds.js btc-updown-15m-1764272700
 */

const { getLiveOddsFromSlug, getLiveOddsFromTokenIndices } = require('./src/polymarket/odds');
const { getMarketBySlug } = require('./src/polymarket/gamma');

async function testLiveOdds() {
  // Get slug from command line or use default
  const slug = process.argv[2] || 'btc-updown-15m-1764272700';
  
  console.log('='.repeat(80));
  console.log('Testing Live Odds Extraction');
  console.log('='.repeat(80));
  console.log(`Market Slug: ${slug}\n`);

  try {
    // Method 1: Get live odds directly from slug (easiest)
    console.log('📊 Method 1: Getting live odds from slug...');
    const oddsData = await getLiveOddsFromSlug(slug);
    
    if (oddsData) {
      console.log('\n✅ Success! Live Odds Data:');
      console.log('─'.repeat(80));
      console.log(`Market: ${oddsData.market.question || oddsData.market.slug}`);
      console.log(`Condition ID: ${oddsData.market.conditionId}`);
      console.log(`Token IDs: [${oddsData.market.tokenIds.join(', ')}]`);
      console.log(`UP Token ID: ${oddsData.market.upTokenId}`);
      console.log(`DOWN Token ID: ${oddsData.market.downTokenId}`);
      console.log(`UP Token Index: ${oddsData.market.upTokenIndex}`);
      console.log(`DOWN Token Index: ${oddsData.market.downTokenIndex}`);
      console.log('');
      
      if (oddsData.odds) {
        console.log('🎲 LIVE ODDS:');
        if (oddsData.odds.up !== null) {
          console.log(`   UP:   ${(oddsData.odds.up * 100).toFixed(2)}%`);
        }
        if (oddsData.odds.down !== null) {
          console.log(`   DOWN: ${(oddsData.odds.down * 100).toFixed(2)}%`);
        }
        console.log('');
      }
      
      if (oddsData.bestBidAsk) {
        console.log('💰 BEST BID/ASK:');
        if (oddsData.bestBidAsk.up) {
          const up = oddsData.bestBidAsk.up;
          console.log(`   UP:   Bid: ${up.bid?.toFixed(4) || 'N/A'}, Ask: ${up.ask?.toFixed(4) || 'N/A'}`);
        }
        if (oddsData.bestBidAsk.down) {
          const down = oddsData.bestBidAsk.down;
          console.log(`   DOWN: Bid: ${down.bid?.toFixed(4) || 'N/A'}, Ask: ${down.ask?.toFixed(4) || 'N/A'}`);
        }
        console.log('');
      }
      
      console.log(`Timestamp: ${new Date(oddsData.timestamp).toISOString()}`);
    } else {
      console.log('❌ Failed to get live odds');
    }

    console.log('\n' + '='.repeat(80));
    
    // Method 2: Step-by-step (if you already have token IDs)
    console.log('\n📊 Method 2: Step-by-step approach...');
    const market = await getMarketBySlug(slug);
    
    if (market && market.upTokenId && market.downTokenId) {
      console.log(`\nExtracted Token IDs:`);
      console.log(`  Condition ID: ${market.conditionId}`);
      console.log(`  UP Token ID: ${market.upTokenId}`);
      console.log(`  DOWN Token ID: ${market.downTokenId}`);
      console.log(`  UP Token Index: ${market.upTokenIndex}`);
      console.log(`  DOWN Token Index: ${market.downTokenIndex}`);
      console.log(`  All Token IDs: [${market.tokenIds.join(', ')}]`);
      
      console.log('\nGetting live odds using token IDs (direct REST API)...');
      const oddsFromTokens = await getLiveOddsFromTokenIds(
        market.upTokenId,
        market.downTokenId
      );
      
      if (oddsFromTokens) {
        console.log('\n✅ Success!');
        console.log(`UP Odds: ${oddsFromTokens.odds.up !== null ? (oddsFromTokens.odds.up * 100).toFixed(2) + '%' : 'N/A'}`);
        console.log(`DOWN Odds: ${oddsFromTokens.odds.down !== null ? (oddsFromTokens.odds.down * 100).toFixed(2) + '%' : 'N/A'}`);
      } else {
        console.log('❌ Failed to get odds from token IDs');
      }
    } else {
      console.log('❌ Failed to extract token IDs from market');
    }

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    console.error(error.stack);
  }
}

// Run test
testLiveOdds().then(() => {
  console.log('\n' + '='.repeat(80));
  console.log('Test completed');
  process.exit(0);
}).catch(error => {
  console.error('\n❌ Fatal error:', error);
  process.exit(1);
});

