/**
 * Interactive Live Market Monitor
 * Prompts user to select timeframe and market, then monitors it
 */

const readline = require('readline');
const LiveMarketMonitor = require('./src/polymarket/live_monitor');
const { findMarketsByTimeframe } = require('./src/polymarket/market_monitor');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function question(prompt) {
  return new Promise((resolve) => {
    rl.question(prompt, resolve);
  });
}

function displayMarket(market, index) {
  const question = (market.question || market.title || '').substring(0, 60);
  const endDate = market.end_date_iso || market.endDate;
  const endTime = endDate ? new Date(endDate).toLocaleString('en-US', { timeZone: 'America/New_York' }) : 'N/A';
  const slug = market.slug || 'N/A';
  
  return `  [${index + 1}] ${question}...
      End: ${endTime} ET
      URL: https://polymarket.com/event/${slug}`;
}

async function selectTimeframe() {
  console.log('\n📊 Select Market Timeframe:');
  console.log('  1. 15 minutes (15m)');
  console.log('  2. 1 hour (1h)');
  console.log('  3. 4 hours (4h)');
  console.log('  4. Daily');
  console.log('  5. Weekly');
  console.log('  6. Monthly');
  
  const answer = await question('\nEnter choice (1-6): ');
  const choice = parseInt(answer.trim());
  
  const timeframes = {
    1: '15m',
    2: '1h',
    3: '4h',
    4: 'daily',
    5: 'weekly',
    6: 'monthly'
  };
  
  if (timeframes[choice]) {
    return timeframes[choice];
  } else {
    console.log('Invalid choice, defaulting to 15m');
    return '15m';
  }
}

async function selectMarket(timeframe) {
  console.log(`\n🔍 Finding live ${timeframe} BTC markets...`);
  const markets = await findMarketsByTimeframe(timeframe);
  
  if (markets.length === 0) {
    console.log(`\n❌ No live ${timeframe} BTC markets found.`);
    return null;
  }
  
  // Markets are already sorted by end date (soonest first)
  // Automatically pick the earliest closing market
  const selectedMarket = markets[0];
  
  if (markets.length === 1) {
    console.log(`\n✅ Found 1 live market. Auto-selecting...`);
  } else {
    console.log(`\n✅ Found ${markets.length} live markets. Auto-selecting earliest closing market...`);
    console.log('\nAvailable markets:');
    markets.slice(0, 5).forEach((market, index) => {
      console.log(displayMarket(market, index));
      console.log('');
    });
    if (markets.length > 5) {
      console.log(`  ... and ${markets.length - 5} more markets`);
    }
    console.log(`\n📌 Selected: Earliest closing market (ends soonest)`);
  }
  
  return selectedMarket;
}

function displayMarketData(data) {
  if (!data) return;

  console.clear();
  console.log('='.repeat(100));
  console.log('📊 LIVE BTC MARKET MONITOR - Updates Every 5 Seconds');
  console.log('='.repeat(100));
  console.log(`Last Update: ${new Date(data.updateTime).toLocaleString()}`);
  console.log(`Update Duration: ${data.updateDuration}ms\n`);

  // Market Info
  console.log('📋 MARKET INFORMATION:');
  console.log(`   Question: ${data.question}`);
  console.log(`   Market ID: ${data.marketId}`);
  console.log(`   URL: https://polymarket.com/event/${data.slug}`);
  console.log(`   Period: ${data.period || 'N/A'}`);
  console.log(`   Start: ${new Date(data.startDate).toLocaleString('en-US', { timeZone: 'America/New_York' })} ET`);
  console.log(`   End: ${new Date(data.endDate).toLocaleString('en-US', { timeZone: 'America/New_York' })} ET`);
  console.log(`   Time Remaining: ${data.timeRemaining ? data.timeRemaining.formatted : 'N/A'}\n`);

  // Price to Beat
  console.log('💰 PRICE TO BEAT (Opening Price):');
  if (data.openingPrice && data.openingPrice.openPrice) {
    console.log(`   Opening Price: $${data.openingPrice.openPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    console.log(`   Source: ${data.openingPrice.source}`);
  } else {
    console.log(`   ❌ Not available`);
  }
  console.log('');

  // Current Prices (Binance as primary)
  console.log('💵 CURRENT PRICES:');
  if (data.binancePrice) {
    console.log(`   BTC/USD (Binance): $${data.binancePrice.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    console.log(`   Source: ${data.binancePrice.source}`);
    
    if (data.openingPrice && data.openingPrice.openPrice) {
      const diff = data.binancePrice.price - data.openingPrice.openPrice;
      const diffPercent = (diff / data.openingPrice.openPrice) * 100;
      const direction = diff >= 0 ? 'UP' : 'DOWN';
      console.log(`   vs Opening: ${diff >= 0 ? '+' : ''}$${diff.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${diffPercent >= 0 ? '+' : ''}${diffPercent.toFixed(2)}%)`);
      console.log(`   Currently: ${direction} ${Math.abs(diffPercent).toFixed(2)}%`);
    }
  } else {
    console.log(`   ❌ Binance price not available`);
  }
  console.log('');

  // Odds and Orderbook Summary
  console.log('🎲 LIVE ODDS & ORDERBOOK (from CLOB REST API):');
  const upSummary = data.orderbookSummary?.up;
  const downSummary = data.orderbookSummary?.down;
  
  // Always show this section, even if data is missing
  if (!data.orderbookSummary) {
    console.log(`   ⚠️  Orderbook summary data not available in marketData`);
    console.log(`   Debug: data.orderbookSummary = ${data.orderbookSummary}`);
  } else if (!upSummary && !downSummary) {
    console.log(`   ⚠️  Orderbook summaries are null (market may not have liquidity yet)`);
    console.log(`   Debug: upSummary = ${upSummary}, downSummary = ${downSummary}`);
  }
  
  if (upSummary || downSummary) {
    // UP Token
    if (upSummary) {
      const upPercent = (upSummary.midPrice * 100).toFixed(2);
      console.log(`   UP:   ${upPercent}%`);
      console.log(`         Bid: ${upSummary.bestBid.price.toFixed(4)} (${upSummary.bestBid.size.toFixed(2)} size)`);
      console.log(`         Ask: ${upSummary.bestAsk.price.toFixed(4)} (${upSummary.bestAsk.size.toFixed(2)} size)`);
      console.log(`         Spread: ${upSummary.spreadPercent.toFixed(2)}% | Liquidity: $${upSummary.totalLiquidity.toFixed(2)}`);
      console.log(`         Orderbook: ${upSummary.totalBids} bids, ${upSummary.totalAsks} asks`);
    } else {
      console.log(`   UP:   ❌ Orderbook not available`);
    }
    
    console.log('');
    
    // DOWN Token
    if (downSummary) {
      const downPercent = (downSummary.midPrice * 100).toFixed(2);
      console.log(`   DOWN: ${downPercent}%`);
      console.log(`         Bid: ${downSummary.bestBid.price.toFixed(4)} (${downSummary.bestBid.size.toFixed(2)} size)`);
      console.log(`         Ask: ${downSummary.bestAsk.price.toFixed(4)} (${downSummary.bestAsk.size.toFixed(2)} size)`);
      console.log(`         Spread: ${downSummary.spreadPercent.toFixed(2)}% | Liquidity: $${downSummary.totalLiquidity.toFixed(2)}`);
      console.log(`         Orderbook: ${downSummary.totalBids} bids, ${downSummary.totalAsks} asks`);
    } else {
      console.log(`   DOWN: ❌ Orderbook not available`);
    }
    
    console.log('');
    
    // Visual bar (use orderbook data if available, otherwise fallback to odds)
    if (upSummary && downSummary) {
      const barLength = 40;
      const upBars = Math.round((upSummary.midPrice * barLength));
      const downBars = barLength - upBars;
      const upBar = '█'.repeat(upBars);
      const downBar = '░'.repeat(downBars);
      console.log(`   [${upBar}${downBar}]`);
      
      console.log('');
      
      // Compact summary
      const upPercent = (upSummary.midPrice * 100).toFixed(2);
      const downPercent = (downSummary.midPrice * 100).toFixed(2);
      console.log(`   📊 COMPACT: UP ${upPercent}% (${upSummary.bestBid.price.toFixed(4)}/${upSummary.bestAsk.price.toFixed(4)}) | DOWN ${downPercent}% (${downSummary.bestBid.price.toFixed(4)}/${downSummary.bestAsk.price.toFixed(4)})`);
    } else if (data.odds && data.odds.up !== null && data.odds.down !== null) {
      const barLength = 40;
      const upBars = Math.round((data.odds.up * barLength));
      const downBars = barLength - upBars;
      const upBar = '█'.repeat(upBars);
      const downBar = '░'.repeat(downBars);
      console.log(`   [${upBar}${downBar}]`);
    }
    
  } else {
    // No orderbook summaries available - try to show odds from other sources
    if (data.odds && data.odds.up !== null && data.odds.down !== null) {
      // Fallback to odds if orderbook not available
      const upPercent = (data.odds.up * 100).toFixed(2);
      const downPercent = (data.odds.down * 100).toFixed(2);
      console.log(`   UP:   ${upPercent}% (from alternative source)`);
      console.log(`   DOWN: ${downPercent}% (from alternative source)`);
      
      // Visual bar
      const barLength = 40;
      const upBars = Math.round((data.odds.up * barLength));
      const downBars = barLength - upBars;
      const upBar = '█'.repeat(upBars);
      const downBar = '░'.repeat(downBars);
      console.log(`   [${upBar}${downBar}]`);
      console.log(`   ⚠️  Orderbook data not available - showing odds from fallback source`);
    } else {
      console.log(`   ❌ No odds or orderbook data available`);
      console.log(`   Possible reasons:`);
      console.log(`   - Market expired or about to expire`);
      console.log(`   - Market has no liquidity yet`);
      console.log(`   - Token IDs: UP=${data.upTokenId ? 'set' : 'missing'}, DOWN=${data.downTokenId ? 'set' : 'missing'}`);
    }
  }
  console.log('');

  // Top 5 Orderbook Levels (if available)
  if (upSummary && downSummary && (upSummary.top5Bids?.length > 0 || upSummary.top5Asks?.length > 0)) {
    console.log('📈 TOP 5 ORDERBOOK LEVELS:');
    console.log(`   UP - Top 5 Bids:`);
    upSummary.top5Bids.slice(0, 5).forEach((bid, i) => {
      console.log(`      ${i + 1}. ${bid.price.toFixed(4)} (${bid.size.toFixed(2)} size)`);
    });
    console.log(`   UP - Top 5 Asks:`);
    upSummary.top5Asks.slice(0, 5).forEach((ask, i) => {
      console.log(`      ${i + 1}. ${ask.price.toFixed(4)} (${ask.size.toFixed(2)} size)`);
    });
    console.log('');
  }

  // Token IDs
  console.log('🔑 TOKEN IDs (used for orderbook queries):');
  const upTokenId = data.upTokenId;
  const downTokenId = data.downTokenId;
  
  // Check if we have actual token IDs (long numbers) or just indices (0, 1)
  const hasActualTokenIds = upTokenId && downTokenId && 
                            upTokenId.toString().length > 10 && 
                            downTokenId.toString().length > 10;
  
  if (hasActualTokenIds) {
    // Show full token IDs (truncated for display)
    const upDisplay = upTokenId.toString();
    const downDisplay = downTokenId.toString();
    console.log(`   UP Token ID:   ${upDisplay.substring(0, 20)}...${upDisplay.substring(upDisplay.length - 10)}`);
    console.log(`   DOWN Token ID: ${downDisplay.substring(0, 20)}...${downDisplay.substring(downDisplay.length - 10)}`);
    console.log(`   Full UP ID:    ${upTokenId}`);
    console.log(`   Full DOWN ID:  ${downTokenId}`);
  } else if (upTokenId !== undefined || downTokenId !== undefined) {
    // Show what we have (might be indices or missing)
    console.log(`   UP Token ID:   ${upTokenId !== undefined ? upTokenId : 'N/A'} ${upTokenId && upTokenId.toString().length <= 2 ? '(index, not actual ID)' : ''}`);
    console.log(`   DOWN Token ID: ${downTokenId !== undefined ? downTokenId : 'N/A'} ${downTokenId && downTokenId.toString().length <= 2 ? '(index, not actual ID)' : ''}`);
    console.log(`   ⚠️  Actual token IDs not extracted yet - using getMarketBySlug to fetch...`);
  } else {
    console.log(`   ❌ Token IDs not available`);
  }
  
  if (data.orderbookSummary?.up || data.orderbookSummary?.down) {
    console.log(`   ✅ Orderbook data fetched using these token IDs`);
  } else if (hasActualTokenIds) {
    console.log(`   ⚠️  Orderbook not available (market may have no liquidity)`);
  }
  console.log('');

  // Market Stats
  console.log('📊 MARKET STATISTICS:');
  console.log(`   Liquidity: $${data.liquidity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  console.log(`   Volume:    $${data.volume.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  console.log(`   Active:    ${data.active ? 'Yes' : 'No'}`);
  console.log('');
}

async function main() {
  try {
    console.log('🚀 Interactive Live Market Monitor');
    console.log('===================================\n');
    
    // Step 1: Select timeframe
    const timeframe = await selectTimeframe();
    
    // Step 2: Select market
    const selectedMarket = await selectMarket(timeframe);
    
    if (!selectedMarket) {
      console.log('No market selected. Exiting...');
      rl.close();
      process.exit(0);
    }
    
    const endDate = selectedMarket.end_date_iso || selectedMarket.endDate;
    const endTime = endDate ? new Date(endDate).toLocaleString('en-US', { timeZone: 'America/New_York' }) : 'N/A';
    
    console.log(`\n✅ Selected market: ${selectedMarket.question}`);
    console.log(`   End Time: ${endTime} ET`);
    console.log(`   URL: https://polymarket.com/event/${selectedMarket.slug}\n`);
    
    // Step 3: Start monitoring
    const monitor = new LiveMarketMonitor(5000, timeframe, selectedMarket);
    
    monitor.onUpdate(displayMarketData);
    
    console.log('Starting monitor... Press Ctrl+C to stop.\n');
    
    await monitor.start();
    
    // Graceful shutdown
    process.on('SIGINT', () => {
      console.log('\n\nStopping monitor...');
      monitor.stop();
      rl.close();
      process.exit(0);
    });

    process.on('SIGTERM', () => {
      console.log('\n\nStopping monitor...');
      monitor.stop();
      rl.close();
      process.exit(0);
    });
    
  } catch (error) {
    console.error('Error:', error.message);
    rl.close();
    process.exit(1);
  }
}

main();

