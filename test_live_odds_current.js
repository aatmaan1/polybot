/**
 * Test script that finds a current live market and gets its odds
 */

const { getLiveOddsFromSlug, getLiveOddsFromTokenIndices } = require('./src/polymarket/odds');
const axios = require('axios');

const POLYMARKET_API = 'https://gamma-api.polymarket.com';

async function findCurrentLiveMarket() {
  console.log('🔍 Finding current live BTC-15m market...\n');
  
  const nowUnix = Math.floor(Date.now() / 1000);
  const fifteenMinutes = 15 * 60;
  
  // Check current and next few intervals
  for (let i = 0; i < 8; i++) {
    const intervalTimestamp = Math.floor(nowUnix / fifteenMinutes) * fifteenMinutes + (i * fifteenMinutes);
    const slug = `btc-updown-15m-${intervalTimestamp}`;
    
    try {
      const response = await axios.get(`${POLYMARKET_API}/markets/slug/${slug}`, {
        timeout: 5000
      });
      
      if (response.data) {
        const market = response.data;
        const endDate = market.endDate || market.end_date_iso;
        
        if (endDate && new Date(endDate).getTime() > Date.now()) {
          const timeRemaining = new Date(endDate).getTime() - Date.now();
          const minsRemaining = Math.floor(timeRemaining / 60000);
          
          console.log(`✅ Found live market: ${market.question || slug}`);
          console.log(`   Slug: ${slug}`);
          console.log(`   Time remaining: ${minsRemaining} minutes\n`);
          
          return slug;
        }
      }
    } catch (e) {
      // Market doesn't exist or not live
    }
  }
  
  // Fallback: search for any live BTC market
  console.log('Searching for any live BTC market...\n');
  try {
    const response = await axios.get(`${POLYMARKET_API}/markets`, {
      params: { 
        active: true,
        limit: 50,
        query: 'BTC'
      },
      timeout: 10000
    });
    
    if (response.data && Array.isArray(response.data)) {
      for (const market of response.data) {
        const slug = market.slug;
        const endDate = market.end_date_iso || market.endDate;
        
        if (slug && endDate && new Date(endDate).getTime() > Date.now()) {
          const timeRemaining = new Date(endDate).getTime() - Date.now();
          const minsRemaining = Math.floor(timeRemaining / 60000);
          
          if (minsRemaining > 1) { // At least 1 minute remaining
            console.log(`✅ Found live market: ${market.question || slug}`);
            console.log(`   Slug: ${slug}`);
            console.log(`   Time remaining: ${minsRemaining} minutes\n`);
            
            return slug;
          }
        }
      }
    }
  } catch (e) {
    console.error('Error searching markets:', e.message);
  }
  
  return null;
}

async function testLiveOdds() {
  console.log('='.repeat(80));
  console.log('Testing Live Odds Extraction');
  console.log('='.repeat(80));
  console.log('');

  // Step 1: Find a current live market
  const slug = await findCurrentLiveMarket();
  
  if (!slug) {
    console.log('❌ No live markets found. Please try again later.');
    return;
  }

  // Step 2: Get live odds
  console.log('📊 Getting live odds...\n');
  const oddsData = await getLiveOddsFromSlug(slug);
  
  if (oddsData && oddsData.odds) {
    console.log('✅ SUCCESS! Live Odds Retrieved:\n');
    console.log('─'.repeat(80));
    console.log(`Market: ${oddsData.market.question || oddsData.market.slug}`);
    console.log(`Condition ID: ${oddsData.market.conditionId}`);
    console.log(`Token IDs: [${oddsData.market.tokenIds.join(', ')}]`);
    console.log(`UP Token ID: ${oddsData.market.upTokenId}`);
    console.log(`DOWN Token ID: ${oddsData.market.downTokenId}`);
    console.log('');
    
    if (oddsData.odds.up !== null && oddsData.odds.down !== null) {
      console.log('🎲 LIVE ODDS:');
      console.log(`   UP:   ${(oddsData.odds.up * 100).toFixed(2)}%`);
      console.log(`   DOWN: ${(oddsData.odds.down * 100).toFixed(2)}%`);
      console.log('');
      
      // Visual bar
      const barLength = 40;
      const upBars = Math.round(oddsData.odds.up * barLength);
      const downBars = barLength - upBars;
      const upBar = '█'.repeat(upBars);
      const downBar = '░'.repeat(downBars);
      console.log(`   [${upBar}${downBar}]`);
      console.log('');
    }
    
    if (oddsData.bestBidAsk) {
      console.log('💰 BEST BID/ASK:');
      if (oddsData.bestBidAsk.up) {
        const up = oddsData.bestBidAsk.up;
        if (up.bid !== null && up.ask !== null) {
          console.log(`   UP:   Bid: ${up.bid.toFixed(4)}, Ask: ${up.ask.toFixed(4)}`);
        }
      }
      if (oddsData.bestBidAsk.down) {
        const down = oddsData.bestBidAsk.down;
        if (down.bid !== null && down.ask !== null) {
          console.log(`   DOWN: Bid: ${down.bid.toFixed(4)}, Ask: ${down.ask.toFixed(4)}`);
        }
      }
      console.log('');
    }
    
    console.log(`Timestamp: ${new Date(oddsData.timestamp).toISOString()}`);
  } else {
    console.log('❌ Failed to get live odds.');
    console.log('   This might mean:');
    console.log('   - Market has no orderbook/liquidity yet');
    console.log('   - Market is expired');
    console.log('   - CLOB API is unavailable');
  }
  
  console.log('\n' + '='.repeat(80));
}

// Run test
testLiveOdds().then(() => {
  process.exit(0);
}).catch(error => {
  console.error('\n❌ Fatal error:', error.message);
  console.error(error.stack);
  process.exit(1);
});

