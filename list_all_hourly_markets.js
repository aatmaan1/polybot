/**
 * List ALL live BTC hourly markets with full details
 */

const { findAllBTCMarkets } = require('./src/polymarket/market_monitor');

async function listAllHourlyMarkets() {
  console.log('Finding all BTC markets...\n');
  
  const allMarkets = await findAllBTCMarkets();
  
  // Filter for hourly markets only
  const hourlyMarkets = allMarkets.filter(market => {
    const slug = (market.slug || '').toLowerCase();
    
    // Must have hourly slug pattern: bitcoin-up-or-down-{month}-{day}-{hour}{am/pm}-et
    // Must NOT be 15m market
    const isHourly = slug.includes('bitcoin-up-or-down-') && 
                     (slug.includes('am-et') || slug.includes('pm-et')) &&
                     !slug.includes('15m');
    
    if (!isHourly) return false;
    
    // Must be live
    const endDate = market.end_date_iso || market.endDate;
    if (!endDate) return false;
    
    const endTime = new Date(endDate).getTime();
    const now = Date.now();
    const isLive = endTime > now;
    
    return isLive;
  });
  
  // Sort by end date (soonest first)
  hourlyMarkets.sort((a, b) => {
    const aEnd = new Date(a.end_date_iso || a.endDate || 0).getTime();
    const bEnd = new Date(b.end_date_iso || b.endDate || 0).getTime();
    return aEnd - bEnd;
  });
  
  console.log(`\n${'='.repeat(100)}`);
  console.log(`FOUND ${hourlyMarkets.length} LIVE BTC HOURLY MARKETS`);
  console.log(`${'='.repeat(100)}\n`);
  
  hourlyMarkets.forEach((m, i) => {
    const url = `https://polymarket.com/event/${m.slug}`;
    const end = new Date(m.end_date_iso || m.endDate);
    const now = new Date();
    const minsLeft = Math.floor((end - now) / 60000);
    const hoursLeft = Math.floor(minsLeft / 60);
    const remainingMins = minsLeft % 60;
    
    console.log(`${String(i + 1).padStart(3, ' ')}. ${m.question || m.title}`);
    console.log(`     URL: ${url}`);
    console.log(`     Ends: ${end.toLocaleString()} (${hoursLeft}h ${remainingMins}m remaining)`);
    console.log(`     Condition ID: ${m.conditionId || m.condition_id}`);
    console.log('');
  });
  
  console.log(`\n${'='.repeat(100)}`);
  console.log(`SUMMARY: ${hourlyMarkets.length} live hourly BTC markets`);
  console.log(`${'='.repeat(100)}\n`);
  
  // Also output just URLs for easy copy-paste
  console.log('\n📋 URL LIST (for easy copy-paste):\n');
  hourlyMarkets.forEach((m, i) => {
    const url = `https://polymarket.com/event/${m.slug}`;
    console.log(`${i + 1}. ${url}`);
  });
}

listAllHourlyMarkets().catch(console.error);

