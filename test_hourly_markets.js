/**
 * Test script to find hourly BTC markets
 */

const axios = require('axios');

const POLYMARKET_API = 'https://gamma-api.polymarket.com';

function generateHourlySlug(date, hour) {
  const month = date.toLocaleString('en-US', { month: 'long' }).toLowerCase();
  const day = date.getDate();
  const hour12 = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
  const ampm = hour < 12 ? 'am' : 'pm';
  return `bitcoin-up-or-down-${month}-${day}-${hour12}${ampm}-et`;
}

async function findHourlyMarkets() {
  const now = new Date();
  const markets = [];
  
  console.log('Finding hourly BTC markets...\n');
  
  // Check today and tomorrow
  for (let dayOffset = 0; dayOffset <= 1; dayOffset++) {
    const date = new Date(now);
    date.setDate(date.getDate() + dayOffset);
    date.setHours(0, 0, 0, 0);
    
    // Check all 24 hours
    for (let h = 0; h < 24; h++) {
      const testDate = new Date(date);
      testDate.setHours(h, 0, 0, 0);
      
      const slug = generateHourlySlug(testDate, h);
      
      try {
        const response = await axios.get(`${POLYMARKET_API}/markets`, {
          params: { slug },
          timeout: 5000
        });
        
        if (response.data && Array.isArray(response.data) && response.data.length > 0) {
          const market = response.data[0];
          const endDate = market.endDate || market.end_date_iso;
          
          if (endDate && new Date(endDate).getTime() > Date.now()) {
            markets.push({
              slug: market.slug || slug,
              question: market.question || market.title,
              endDate,
              conditionId: market.conditionId || market.condition_id,
              startDate: market.startDate || market.start_date_iso
            });
          }
        }
        
        await new Promise(resolve => setTimeout(resolve, 50));
      } catch (e) {
        // Market doesn't exist for this hour
      }
    }
  }
  
  // Sort by end date
  markets.sort((a, b) => new Date(a.endDate) - new Date(b.endDate));
  
  console.log(`Found ${markets.length} live hourly markets:\n`);
  
  markets.forEach((m, i) => {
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
  
  if (markets.length > 0) {
    console.log('\n=== LATEST 5 HOURLY MARKETS ===\n');
    markets.slice(0, 5).forEach((m, i) => {
      const url = `https://polymarket.com/event/${m.slug}`;
      console.log(`${i + 1}. ${url}`);
    });
  }
  
  return markets;
}

findHourlyMarkets().catch(console.error);

