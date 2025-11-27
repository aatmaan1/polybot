/**
 * Get all details for hourly BTC markets
 */

const { findAllBTCMarkets, getMarketData } = require('./src/polymarket/market_monitor');

async function getHourlyMarketDetails() {
  console.log('Finding all BTC markets (15m + hourly)...\n');
  
  const allMarkets = await findAllBTCMarkets();
  
  // Filter for hourly markets (1h period)
  // Hourly markets have slug pattern: bitcoin-up-or-down-{month}-{day}-{hour}{am/pm}-et
  // They DON'T have "15m" in the slug and DON'T have time ranges like "8:15AM-8:30AM"
  const hourlyMarkets = allMarkets.filter(market => {
    const question = (market.question || market.title || '').toLowerCase();
    const slug = (market.slug || '').toLowerCase();
    
    // Must NOT be a 15m market (exclude those)
    if (slug.includes('btc-updown-15m-') || slug.includes('15m')) {
      return false;
    }
    
    // Must have the hourly slug pattern
    const isHourlySlug = slug.includes('bitcoin-up-or-down-') && 
                         (slug.includes('-am-et') || slug.includes('-pm-et'));
    
    // Or check question format: "November 27, 8AM ET" (single hour, not range)
    const isHourlyQuestion = question.includes('am et') || question.includes('pm et');
    const isNotRange = !question.includes('-'); // Hourly markets don't have time ranges
    
    // Must be live
    const endDate = market.end_date_iso || market.endDate;
    const isLive = endDate && new Date(endDate).getTime() > Date.now();
    
    return (isHourlySlug || (isHourlyQuestion && isNotRange)) && isLive;
  });
  
  console.log(`Found ${hourlyMarkets.length} live hourly BTC markets\n`);
  console.log('Getting full details for latest 5 markets...\n');
  
  // Get full details for latest 5
  const latestMarkets = hourlyMarkets.slice(0, 5);
  
  for (let i = 0; i < latestMarkets.length; i++) {
    const market = latestMarkets[i];
    console.log(`\n${'='.repeat(80)}`);
    console.log(`MARKET ${i + 1}: ${market.question || market.title}`);
    console.log(`${'='.repeat(80)}`);
    
    const details = await getMarketData(market);
    
    if (details) {
      console.log(`\n📋 BASIC INFO:`);
      console.log(`   Market ID: ${details.marketId}`);
      console.log(`   Slug: ${details.slug}`);
      console.log(`   URL: https://polymarket.com/event/${details.slug}`);
      console.log(`   Active: ${details.active}`);
      
      console.log(`\n⏰ TIMING:`);
      console.log(`   Start: ${details.startDate ? new Date(details.startDate).toLocaleString() : 'N/A'}`);
      console.log(`   End: ${details.endDate ? new Date(details.endDate).toLocaleString() : 'N/A'}`);
      console.log(`   Period: ${details.period || 'N/A'}`);
      if (details.timeRemaining) {
        if (details.timeRemaining.expired) {
          console.log(`   Time Remaining: EXPIRED`);
        } else {
          console.log(`   Time Remaining: ${details.timeRemaining.formatted}`);
        }
      }
      
      console.log(`\n💰 PRICE:`);
      console.log(`   Strike Price: ${details.strikePrice ? '$' + details.strikePrice.toLocaleString() : 'N/A'}`);
      
      console.log(`\n🎯 TOKEN IDs:`);
      console.log(`   UP Token ID: ${details.upTokenId}`);
      console.log(`   DOWN Token ID: ${details.downTokenId}`);
      if (details.tokenIds.clobTokenIds) {
        console.log(`   CLOB Token IDs: ${JSON.stringify(details.tokenIds.clobTokenIds)}`);
      }
      
      console.log(`\n📊 ODDS:`);
      console.log(`   UP: ${details.odds.up !== null ? (details.odds.up * 100).toFixed(2) + '%' : 'N/A'}`);
      console.log(`   DOWN: ${details.odds.down !== null ? (details.odds.down * 100).toFixed(2) + '%' : 'N/A'}`);
      
      console.log(`\n💵 BEST BID/ASK:`);
      if (details.bestBidAsk.up) {
        console.log(`   UP - Bid: ${details.bestBidAsk.up.bid} @ ${details.bestBidAsk.up.bidSize}`);
        console.log(`   UP - Ask: ${details.bestBidAsk.up.ask} @ ${details.bestBidAsk.up.askSize}`);
      } else {
        console.log(`   UP: N/A`);
      }
      if (details.bestBidAsk.down) {
        console.log(`   DOWN - Bid: ${details.bestBidAsk.down.bid} @ ${details.bestBidAsk.down.bidSize}`);
        console.log(`   DOWN - Ask: ${details.bestBidAsk.down.ask} @ ${details.bestBidAsk.down.askSize}`);
      } else {
        console.log(`   DOWN: N/A`);
      }
      
      console.log(`\n📚 ORDERBOOK:`);
      if (details.orderbooks.up) {
        console.log(`   UP - Bids: ${details.orderbooks.up.bids.length} levels, Asks: ${details.orderbooks.up.asks.length} levels`);
      } else {
        console.log(`   UP: Not available (404 or no liquidity)`);
      }
      if (details.orderbooks.down) {
        console.log(`   DOWN - Bids: ${details.orderbooks.down.bids.length} levels, Asks: ${details.orderbooks.down.asks.length} levels`);
      } else {
        console.log(`   DOWN: Not available (404 or no liquidity)`);
      }
      
      console.log(`\n📈 MARKET STATS:`);
      console.log(`   Liquidity: $${details.liquidity.toLocaleString()}`);
      console.log(`   Volume: $${details.volume.toLocaleString()}`);
      console.log(`   Last Updated: ${new Date(details.lastUpdated).toLocaleString()}`);
    }
    
    // Small delay between markets
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  
  console.log(`\n\n${'='.repeat(80)}`);
  console.log(`SUMMARY: Found ${hourlyMarkets.length} live hourly BTC markets`);
  console.log(`${'='.repeat(80)}\n`);
  
  // List all URLs
  console.log('All Live Hourly Market URLs:');
  hourlyMarkets.slice(0, 10).forEach((m, i) => {
    const url = `https://polymarket.com/event/${m.slug}`;
    const end = new Date(m.end_date_iso || m.endDate);
    const minsLeft = Math.floor((end - Date.now()) / 60000);
    console.log(`${i + 1}. ${url} (${minsLeft} min remaining)`);
  });
}

getHourlyMarketDetails().catch(console.error);

