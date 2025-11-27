/**
 * Live Market Monitor - Standalone Script
 * Monitors latest 15-minute BTC market and updates every 5 seconds
 */

const LiveMarketMonitor = require('./src/polymarket/live_monitor');

// Create monitor instance (5 second updates)
const monitor = new LiveMarketMonitor(5000);

// Track update count
let updateCount = 0;

// Display function
function displayMarketData(data) {
  if (!data) return;
  
  updateCount++;

  console.clear();
  console.log('='.repeat(100));
  console.log('📊 LIVE BTC MARKET MONITOR - Updates Every 5 Seconds');
  console.log('='.repeat(100));
  console.log(`Update #${updateCount} | Last Update: ${new Date(data.updateTime).toLocaleString()}`);
  console.log(`Update Duration: ${data.updateDuration}ms | Status: ${data.isRunning !== false ? '🟢 Running' : '🔴 Stopped'}\n`);

  // Market Info
  console.log('📋 MARKET INFORMATION:');
  console.log(`   Question: ${data.question}`);
  console.log(`   Market ID: ${data.marketId}`);
  console.log(`   URL: https://polymarket.com/event/${data.slug}`);
  console.log(`   Period: ${data.period || '15m'}`);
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

  // Current Prices
  console.log('💵 CURRENT PRICES:');
  if (data.chainlinkPrice) {
    console.log(`   BTC/USD (Chainlink): $${data.chainlinkPrice.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    console.log(`   Source: ${data.chainlinkPrice.source}`);
    
    if (data.openingPrice && data.openingPrice.openPrice) {
      const diff = data.chainlinkPrice.price - data.openingPrice.openPrice;
      const diffPercent = (diff / data.openingPrice.openPrice) * 100;
      const direction = diff >= 0 ? 'UP' : 'DOWN';
      const emoji = diff >= 0 ? '📈' : '📉';
      console.log(`   ${emoji} vs Opening: ${diff >= 0 ? '+' : ''}$${diff.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${diffPercent >= 0 ? '+' : ''}${diffPercent.toFixed(2)}%)`);
      console.log(`   Currently: ${direction} ${Math.abs(diffPercent).toFixed(2)}%`);
    }
  } else {
    console.log(`   ❌ Chainlink price not available`);
  }

  if (data.binancePrice) {
    console.log(`   `);
    console.log(`   📊 Binance (Reference): $${data.binancePrice.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    if (data.chainlinkPrice) {
      const diff = data.binancePrice.price - data.chainlinkPrice.price;
      const diffPercent = (diff / data.chainlinkPrice.price) * 100;
      console.log(`   vs Chainlink: ${diff >= 0 ? '+' : ''}$${diff.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${diffPercent >= 0 ? '+' : ''}${diffPercent.toFixed(2)}%)`);
    }
  }
  console.log('');

  // Odds
  console.log('🎲 LIVE ODDS (from CLOB REST API):');
  if (data.odds.up !== null && data.odds.down !== null) {
    const upPercent = (data.odds.up * 100).toFixed(2);
    const downPercent = (data.odds.down * 100).toFixed(2);
    console.log(`   UP:   ${upPercent}%`);
    console.log(`   DOWN: ${downPercent}%`);
    
    // Visual bar
    const barLength = 40;
    const upBars = Math.round((data.odds.up * barLength));
    const downBars = barLength - upBars;
    const upBar = '█'.repeat(upBars);
    const downBar = '░'.repeat(downBars);
    console.log(`   [${upBar}${downBar}]`);
    
    // Best Bid/Ask
    if (data.bestBidAsk && data.bestBidAsk.up) {
      const upBidAsk = data.bestBidAsk.up;
      const downBidAsk = data.bestBidAsk.down;
      if (upBidAsk.bid !== null && upBidAsk.ask !== null) {
        console.log(`   Best Bid/Ask UP:   ${upBidAsk.bid.toFixed(4)} / ${upBidAsk.ask.toFixed(4)}`);
        console.log(`   Best Bid/Ask DOWN: ${downBidAsk.bid.toFixed(4)} / ${downBidAsk.ask.toFixed(4)}`);
      }
    }
  } else {
    console.log(`   ❌ Odds not available`);
  }
  console.log('');

  // Token IDs
  console.log('🔑 TOKEN IDs:');
  console.log(`   UP Token ID:   ${data.upTokenId || data.tokenIds?.clobTokenIds?.[0] || 'N/A'}`);
  console.log(`   DOWN Token ID: ${data.downTokenId || data.tokenIds?.clobTokenIds?.[1] || 'N/A'}`);
  console.log('');

  // Market Stats
  console.log('📊 MARKET STATISTICS:');
  console.log(`   Liquidity: $${(data.liquidity || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  console.log(`   Volume: $${(data.volume || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  console.log(`   Active: ${data.active ? 'Yes' : 'No'}`);
  console.log('');

  console.log('='.repeat(100));
  console.log('Press Ctrl+C to stop monitoring');
}

// Error handler
function handleError(error) {
  console.error('\n[LiveMonitor] Error:', error.message);
}

// Setup callbacks
monitor.onUpdate(displayMarketData);
monitor.onError(handleError);

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n\n[LiveMonitor] Shutting down...');
  monitor.stop();
  process.exit(0);
});

// Start monitoring
console.log('🚀 Starting Live Market Monitor...\n');
monitor.start().catch(error => {
  console.error('Failed to start monitor:', error);
  process.exit(1);
});

