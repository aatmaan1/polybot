/**
 * Example: How to get live odds from an identified live market
 * 
 * This demonstrates the exact workflow:
 * 1. You have a market slug (or condition ID)
 * 2. Extract token IDs (UP and DOWN) from the market
 * 3. Get live odds using those token IDs
 */

const { getLiveOddsFromSlug, getLiveOddsFromTokenIds } = require('./src/polymarket/odds');
const { getMarketBySlug } = require('./src/polymarket/gamma');

async function example() {
  // Example market slug
  const slug = "btc-updown-15m-1764272700";
  
  console.log('Example: Getting Live Odds from Market');
  console.log('='.repeat(60));
  
  // OPTION 1: One-step approach (recommended)
  // Just pass the slug and get everything back
  console.log('\n📌 Option 1: One-step approach');
  console.log(`const oddsData = await getLiveOddsFromSlug("${slug}");`);
  
  const oddsData = await getLiveOddsFromSlug(slug);
  
  if (oddsData) {
    console.log('\n✅ Result:');
    console.log(`  Condition ID: ${oddsData.market.conditionId}`);
    console.log(`  UP Token ID: ${oddsData.market.upTokenId}`);
    console.log(`  DOWN Token ID: ${oddsData.market.downTokenId}`);
    console.log(`  UP Odds: ${(oddsData.odds.up * 100).toFixed(2)}%`);
    console.log(`  DOWN Odds: ${(oddsData.odds.down * 100).toFixed(2)}%`);
    console.log(`  UP Bid/Ask: ${oddsData.bestBidAsk.up.bid?.toFixed(4)} / ${oddsData.bestBidAsk.up.ask?.toFixed(4)}`);
  }
  
  // OPTION 2: Step-by-step approach (if you already have token IDs)
  console.log('\n\n📌 Option 2: Step-by-step approach');
  console.log('Step 1: Get market and extract token IDs');
  console.log(`const market = await getMarketBySlug("${slug}");`);
  
  const market = await getMarketBySlug(slug);
  
  if (market) {
    console.log('\n✅ Extracted:');
    console.log(`  Condition ID: ${market.conditionId}`);
    console.log(`  Token IDs: [${market.tokenIds.join(', ')}]`);
    console.log(`  UP Token ID: ${market.upTokenId}`);
    console.log(`  DOWN Token ID: ${market.downTokenId}`);
    
    console.log('\nStep 2: Get live odds using token IDs');
    console.log(`const odds = await getLiveOddsFromTokenIds(`);
    console.log(`  "${market.conditionId}",`);
    console.log(`  "${market.upTokenId}",`);
    console.log(`  "${market.downTokenId}"`);
    console.log(`);`);
    
    const odds = await getLiveOddsFromTokenIds(
      market.conditionId,
      market.upTokenId,
      market.downTokenId
    );
    
    if (odds) {
      console.log('\n✅ Result:');
      console.log(`  UP Odds: ${(odds.odds.up * 100).toFixed(2)}%`);
      console.log(`  DOWN Odds: ${(odds.odds.down * 100).toFixed(2)}%`);
      console.log(`  UP Bid/Ask: ${odds.bestBidAsk.up.bid?.toFixed(4)} / ${odds.bestBidAsk.up.ask?.toFixed(4)}`);
    }
  }
  
  console.log('\n' + '='.repeat(60));
}

// Run example
example().catch(console.error);

