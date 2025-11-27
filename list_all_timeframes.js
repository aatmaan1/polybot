/**
 * List ALL live BTC markets by timeframe (15m, 1h, 4h, daily, weekly, monthly)
 */

const { findAllBTCMarkets } = require('./src/polymarket/market_monitor');

function categorizeMarket(market) {
  const slug = (market.slug || '').toLowerCase();
  const question = (market.question || market.title || '').toLowerCase();
  
  // Check in order of specificity (most specific first)
  if (slug.includes('btc-updown-4h-') || (slug.includes('4h') && slug.includes('updown'))) {
    return '4h';
  }
  if (slug.includes('btc-updown-15m-') || (slug.includes('15m') && slug.includes('updown'))) {
    return '15m';
  }
  if (slug.includes('bitcoin-up-or-down-on-') && !slug.includes('am-et') && !slug.includes('pm-et')) {
    return 'daily';
  }
  if (slug.includes('bitcoin-up-or-down-') && (slug.includes('am-et') || slug.includes('pm-et')) && !slug.includes('15m')) {
    return '1h';
  }
  
  // Weekly markets: date ranges, "november 24-30", "what price will hit" with date ranges
  if (slug.includes('bitcoin-above-on-') ||
      question.includes('november 24-30') ||
      question.includes('december') && question.includes('what price will') ||
      (question.includes('what price will') && question.includes('hit') && question.includes('november') && !question.includes('hit in'))) {
    return 'weekly';
  }
  
  // Monthly markets: "what price will bitcoin hit in {month}"
  if (slug.includes('what-price-will-bitcoin-hit-in-') ||
      (question.includes('what price will') && question.includes('hit in') && 
       (question.includes('november') || question.includes('december') || 
        question.includes('january') || question.includes('february') ||
        question.includes('march') || question.includes('april') ||
        question.includes('may') || question.includes('june') ||
        question.includes('july') || question.includes('august') ||
        question.includes('september') || question.includes('october')))) {
    return 'monthly';
  }
  
  return 'other';
}

async function listAllTimeframes() {
  console.log('Finding all BTC markets...\n');
  
  const allMarkets = await findAllBTCMarkets();
  
  // Filter for live markets only
  const now = Date.now();
  const liveMarkets = allMarkets.filter(market => {
    const endDate = market.end_date_iso || market.endDate;
    if (!endDate) return false;
    return new Date(endDate).getTime() > now;
  });
  
  // Categorize markets
  const categorized = {
    '15m': [],
    '1h': [],
    '4h': [],
    'daily': [],
    'weekly': [],
    'monthly': [],
    'other': []
  };
  
  liveMarkets.forEach(market => {
    const category = categorizeMarket(market);
    categorized[category].push(market);
  });
  
  // Sort each category by end date
  Object.keys(categorized).forEach(key => {
    categorized[key].sort((a, b) => {
      const aEnd = new Date(a.end_date_iso || a.endDate || 0).getTime();
      const bEnd = new Date(b.end_date_iso || b.endDate || 0).getTime();
      return aEnd - bEnd;
    });
  });
  
  // Display results
  console.log(`${'='.repeat(100)}`);
  console.log(`LIVE BTC MARKETS BY TIMEFRAME`);
  console.log(`${'='.repeat(100)}\n`);
  
  const timeframes = [
    { key: '15m', name: '15-Minute Markets' },
    { key: '1h', name: 'Hourly Markets' },
    { key: '4h', name: '4-Hour Markets' },
    { key: 'daily', name: 'Daily Markets' },
    { key: 'weekly', name: 'Weekly Markets' },
    { key: 'monthly', name: 'Monthly Markets' }
  ];
  
  timeframes.forEach(({ key, name }) => {
    const markets = categorized[key];
    console.log(`\n${'─'.repeat(100)}`);
    console.log(`${name.toUpperCase()} (${markets.length} live markets)`);
    console.log(`${'─'.repeat(100)}\n`);
    
    if (markets.length === 0) {
      console.log('  No live markets found.\n');
      return;
    }
    
    markets.forEach((m, i) => {
      const url = `https://polymarket.com/event/${m.slug}`;
      const end = new Date(m.end_date_iso || m.endDate);
      const minsLeft = Math.floor((end - now) / 60000);
      const hoursLeft = Math.floor(minsLeft / 60);
      const remainingMins = minsLeft % 60;
      
      console.log(`  ${String(i + 1).padStart(3, ' ')}. ${m.question || m.title}`);
      console.log(`       URL: ${url}`);
      console.log(`       Ends: ${end.toLocaleString()} (${hoursLeft}h ${remainingMins}m remaining)`);
      console.log(`       Condition ID: ${m.conditionId || m.condition_id}`);
      console.log('');
    });
  });
  
  // Summary
  console.log(`\n${'='.repeat(100)}`);
  console.log(`SUMMARY`);
  console.log(`${'='.repeat(100)}`);
  timeframes.forEach(({ key, name }) => {
    console.log(`  ${name}: ${categorized[key].length} markets`);
  });
  console.log(`  Total Live Markets: ${liveMarkets.length}`);
  console.log(`${'='.repeat(100)}\n`);
  
  // URL lists for easy copy-paste
  console.log('\n📋 URL LISTS BY TIMEFRAME:\n');
  timeframes.forEach(({ key, name }) => {
    const markets = categorized[key];
    if (markets.length > 0) {
      console.log(`${name}:`);
      markets.forEach((m, i) => {
        const url = `https://polymarket.com/event/${m.slug}`;
        console.log(`  ${i + 1}. ${url}`);
      });
      console.log('');
    }
  });
}

listAllTimeframes().catch(console.error);

