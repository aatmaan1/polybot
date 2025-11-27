/**
 * Quick script to get URLs of latest live BTC-15m markets
 */

const axios = require('axios');

const POLYMARKET_API = 'https://gamma-api.polymarket.com';

async function getLiveMarketURLs() {
  const nowUnix = Math.floor(Date.now() / 1000);
  const fifteenMinutes = 15 * 60;
  const liveMarkets = [];
  
  console.log('Finding latest live BTC-15m markets...\n');
  
  // Check current and next intervals
  for (let i = -8; i < 24; i++) {
    const intervalTimestamp = Math.floor(nowUnix / fifteenMinutes) * fifteenMinutes - (i * fifteenMinutes);
    const slug = `btc-updown-15m-${intervalTimestamp}`;
    
    try {
      const response = await axios.get(`${POLYMARKET_API}/markets`, {
        params: { slug },
        timeout: 5000
      });
      
      if (response.data && Array.isArray(response.data) && response.data.length > 0) {
        const market = response.data[0];
        const endDate = market.endDate || market.end_date_iso;
        
        if (endDate && new Date(endDate).getTime() > Date.now()) {
          liveMarkets.push({
            slug: market.slug || slug,
            question: market.question || market.title,
            endDate,
            conditionId: market.conditionId || market.condition_id
          });
        }
      }
      
      await new Promise(resolve => setTimeout(resolve, 50));
    } catch (e) {
      // Market doesn't exist for this timestamp
    }
  }
  
  // Sort by end date (soonest first)
  liveMarkets.sort((a, b) => new Date(a.endDate) - new Date(b.endDate));
  
  console.log(`Found ${liveMarkets.length} LIVE BTC-15m markets:\n`);
  
  liveMarkets.forEach((m, i) => {
    const url = `https://polymarket.com/event/${m.slug}`;
    const end = new Date(m.endDate);
    const now = new Date();
    const minsLeft = Math.floor((end - now) / 60000);
    
    console.log(`${i + 1}. ${m.question}`);
    console.log(`   URL: ${url}`);
    console.log(`   Ends: ${end.toLocaleString()} (${minsLeft} minutes remaining)`);
    console.log(`   Condition ID: ${m.conditionId}`);
    console.log('');
  });
  
  if (liveMarkets.length > 0) {
    console.log('\n=== LATEST 3 MARKETS (Most Recent) ===\n');
    liveMarkets.slice(0, 3).forEach((m, i) => {
      const url = `https://polymarket.com/event/${m.slug}`;
      console.log(`${i + 1}. ${url}`);
    });
  }
}

getLiveMarketURLs().catch(console.error);

