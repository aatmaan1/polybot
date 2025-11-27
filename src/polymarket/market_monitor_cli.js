/**
 * CLI tool for BTC Market Monitor
 * Run with: node src/polymarket/market_monitor_cli.js
 */

const { BTCMarketMonitor } = require('./market_monitor');

// Initialize monitor
const monitor = new BTCMarketMonitor();

// Set up update callback
monitor.onUpdate((markets) => {
  console.log('\n=== Market Update ===');
  console.log(`Total live markets: ${markets.length}`);
  
  // Show top 5 markets
  const topMarkets = markets
    .filter(m => !m.timeRemaining || !m.timeRemaining.expired)
    .sort((a, b) => {
      // Sort by time remaining (soonest first)
      const aTime = a.timeRemaining ? a.timeRemaining.ms : Infinity;
      const bTime = b.timeRemaining ? b.timeRemaining.ms : Infinity;
      return aTime - bTime;
    })
    .slice(0, 5);
  
  topMarkets.forEach((market, i) => {
    console.log(`\n${i + 1}. ${market.question}`);
    console.log(`   Market ID: ${market.marketId}`);
    console.log(`   Period: ${market.period || 'N/A'}`);
    console.log(`   Strike: ${market.strikePrice ? '$' + market.strikePrice.toLocaleString() : 'N/A'}`);
    console.log(`   Time Remaining: ${market.timeRemaining ? market.timeRemaining.formatted : 'N/A'}`);
    console.log(`   Odds - UP: ${market.odds.up ? (market.odds.up * 100).toFixed(2) + '%' : 'N/A'}`);
    console.log(`   Odds - DOWN: ${market.odds.down ? (market.odds.down * 100).toFixed(2) + '%' : 'N/A'}`);
    console.log(`   Token IDs - UP: ${market.upTokenId}, DOWN: ${market.downTokenId}`);
    if (market.bestBidAsk.up) {
      console.log(`   Best Bid/Ask (UP): ${market.bestBidAsk.up.bid} / ${market.bestBidAsk.up.ask}`);
    }
  });
});

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n\nShutting down market monitor...');
  monitor.stop();
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\n\nShutting down market monitor...');
  monitor.stop();
  process.exit(0);
});

// Start monitoring
console.log('Starting BTC Market Monitor...');
console.log('Press Ctrl+C to stop\n');

monitor.start(30000) // Update every 30 seconds
  .then(() => {
    console.log('Monitor started successfully');
  })
  .catch(error => {
    console.error('Failed to start monitor:', error);
    process.exit(1);
  });

