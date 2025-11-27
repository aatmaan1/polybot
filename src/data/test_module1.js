/**
 * Test script for Module 1: Data Source
 * Tests Binance WebSocket, REST API, and State management
 */

const binanceWS = require('./binance_ws');
const binanceREST = require('./binance_rest');
const state = require('./state');
const { formatTime } = require('../utils/time');

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  red: '\x1b[31m'
};

/**
 * Display current state summary
 */
function displayState() {
  console.clear();
  console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}  MODULE 1 TEST - BTC Data Source${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════${colors.reset}\n`);

  // Current Price
  const currentPrice = state.getCurrentPrice();
  if (currentPrice) {
    console.log(`${colors.green}✓ Current BTC Price: $${currentPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${colors.reset}`);
  } else {
    console.log(`${colors.red}✗ No price data available${colors.reset}`);
  }

  // Trades
  const trades = state.getRecentTrades(10);
  console.log(`\n${colors.bright}Trades (last 10):${colors.reset}`);
  if (trades.length > 0) {
    trades.slice(-5).forEach(trade => {
      const side = trade.isBuyerMaker ? 'SELL' : 'BUY';
      const color = trade.isBuyerMaker ? colors.red : colors.green;
      console.log(`  ${color}${side}${colors.reset} @ $${trade.price.toFixed(2)} | Qty: ${trade.quantity.toFixed(6)} | ${formatTime(trade.time)}`);
    });
    console.log(`  ${colors.cyan}Total trades stored: ${state.trades.length}${colors.reset}`);
  } else {
    console.log(`  ${colors.yellow}No trades yet...${colors.reset}`);
  }

  // Candles by timeframe
  console.log(`\n${colors.bright}Candles by Timeframe:${colors.reset}`);
  const timeframes = ['1m', '15m', '1h', '4h', '1d', '1w', '1M'];
  
  timeframes.forEach(tf => {
    const candles = state.getCandles(tf);
    if (candles.length > 0) {
      const latest = candles[candles.length - 1];
      const change = latest.close - latest.open;
      const changePercent = ((change / latest.open) * 100).toFixed(2);
      const changeColor = change >= 0 ? colors.green : colors.red;
      
      // Special notes for longer timeframes
      let note = '';
      if (tf === '1d') {
        note = ' (Updates once per day, using REST fallback)';
      } else if (tf === '1w') {
        note = ' (Updates weekly, using REST fallback)';
      } else if (tf === '1M') {
        note = ' (Updates monthly, using REST fallback)';
      }
      
      console.log(`\n  ${colors.bright}${tf.toUpperCase()}${colors.reset} (${candles.length}/100 candles)${colors.cyan}${note}${colors.reset}`);
      console.log(`    Latest: $${latest.close.toFixed(2)} | ${changeColor}${change >= 0 ? '+' : ''}${changePercent}%${colors.reset}`);
      console.log(`    OHLC: O:$${latest.open.toFixed(2)} H:$${latest.high.toFixed(2)} L:$${latest.low.toFixed(2)} C:$${latest.close.toFixed(2)}`);
      console.log(`    Volume: ${latest.volume.toFixed(2)} | ${latest.isClosed ? 'Closed' : 'Open'}`);
      console.log(`    Time: ${formatTime(latest.openTime)} → ${formatTime(latest.closeTime)}`);
      
      // Show date range covered for longer timeframes
      if (['1d', '1w', '1M'].includes(tf) && candles.length > 1) {
        const oldest = candles[0];
        const daysCovered = Math.floor((latest.closeTime - oldest.openTime) / (1000 * 60 * 60 * 24));
        const weeksCovered = Math.floor(daysCovered / 7);
        const monthsCovered = Math.floor(daysCovered / 30);
        
        if (tf === '1d') {
          console.log(`    Date Range: ${daysCovered} days of data`);
        } else if (tf === '1w') {
          console.log(`    Date Range: ${weeksCovered} weeks (${daysCovered} days) of data`);
        } else if (tf === '1M') {
          console.log(`    Date Range: ${monthsCovered} months (${daysCovered} days) of data`);
        }
      }
    } else {
      let warning = '';
      if (['1d', '1w', '1M'].includes(tf)) {
        warning = ' (May take a moment - using REST fallback)';
      }
      console.log(`\n  ${colors.yellow}${tf.toUpperCase()}: No data yet...${warning}${colors.reset}`);
    }
  });

  // Orderbook
  const orderbook = state.getOrderbook();
  console.log(`\n${colors.bright}Orderbook:${colors.reset}`);
  if (orderbook && orderbook.bids && orderbook.asks) {
    const bestBid = orderbook.bids[0];
    const bestAsk = orderbook.asks[0];
    const spread = bestAsk[0] - bestBid[0];
    const spreadPercent = ((spread / bestBid[0]) * 100).toFixed(4);
    
    console.log(`  Best Bid: ${colors.green}$${bestBid[0].toFixed(2)}${colors.reset} (${bestBid[1].toFixed(6)})`);
    console.log(`  Best Ask: ${colors.red}$${bestAsk[0].toFixed(2)}${colors.reset} (${bestAsk[1].toFixed(6)})`);
    console.log(`  Spread: $${spread.toFixed(2)} (${spreadPercent}%)`);
    console.log(`  Updated: ${formatTime(orderbook.timestamp)}`);
  } else {
    console.log(`  ${colors.yellow}No orderbook data yet...${colors.reset}`);
  }

  // WebSocket Status
  const wsStatus = binanceWS.getStatus();
  console.log(`\n${colors.bright}WebSocket Status:${colors.reset}`);
  console.log(`  Connected: ${wsStatus.connected ? colors.green + 'YES' : colors.red + 'NO'}${colors.reset}`);
  console.log(`  Subscriptions: ${wsStatus.subscriptions.join(', ')}`);

  console.log(`\n${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.cyan}Press Ctrl+C to stop${colors.reset}\n`);
}

/**
 * Run the test
 */
async function runTest() {
  console.log(`${colors.bright}${colors.cyan}Starting Module 1 Test...${colors.reset}\n`);

  try {
    // Step 1: Cold start - fetch initial data
    console.log(`${colors.yellow}[1/3] Cold start: Fetching historical data...${colors.reset}`);
    await binanceREST.coldStart();
    console.log(`${colors.green}✓ Cold start complete${colors.reset}\n`);

    // Step 2: Connect WebSocket
    console.log(`${colors.yellow}[2/3] Connecting to Binance WebSocket...${colors.reset}`);
    binanceWS.connect();
    
    // Wait a bit for WebSocket to connect
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    if (binanceWS.getStatus().connected) {
      console.log(`${colors.green}✓ WebSocket connected${colors.reset}\n`);
    } else {
      console.log(`${colors.yellow}⚠ WebSocket connecting... (will retry)${colors.reset}\n`);
    }

    // Step 3: Display live updates
    console.log(`${colors.yellow}[3/3] Starting live data display...${colors.reset}\n`);
    console.log(`${colors.cyan}Data will update every 2 seconds...${colors.reset}\n`);
    
    // Initial display
    displayState();

    // Update display every 2 seconds
    const interval = setInterval(() => {
      displayState();
    }, 2000);

    // Handle graceful shutdown
    process.on('SIGINT', () => {
      console.log(`\n${colors.yellow}Shutting down...${colors.reset}`);
      clearInterval(interval);
      binanceWS.disconnect();
      console.log(`${colors.green}Test completed!${colors.reset}\n`);
      process.exit(0);
    });

  } catch (error) {
    console.error(`${colors.red}Error during test:${colors.reset}`, error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

// Run the test if executed directly
if (require.main === module) {
  runTest();
}

module.exports = { runTest, displayState };

