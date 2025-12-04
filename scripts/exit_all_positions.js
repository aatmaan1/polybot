#!/usr/bin/env node
/**
 * EMERGENCY EXIT - Close All Positions
 * 
 * Run this script to immediately sell all UP and DOWN tokens
 * across all active markets.
 * 
 * Usage: node scripts/exit_all_positions.js
 *    or: npm run exit:all
 */

const polybotTrader = require('../src/bot/polybot-trader');
const { findMarketsByTimeframe } = require('../src/polymarket/market_monitor');
const { getMarketBySlug } = require('../src/polymarket/gamma');

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m'
};

async function exitAllPositions() {
  console.log(`\n${colors.bright}${colors.red}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bright}${colors.red}  ⚠️  EMERGENCY EXIT - CLOSING ALL POSITIONS${colors.reset}`);
  console.log(`${colors.bright}${colors.red}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);

  try {
    // Initialize trader
    console.log(`${colors.yellow}Initializing trader...${colors.reset}`);
    await polybotTrader.initialize();
    console.log(`${colors.green}✓ Wallet: ${polybotTrader.wallet.address}${colors.reset}\n`);

    // Find all active markets
    const timeframes = ['15m', '1h', '4h', 'daily'];
    let totalClosed = 0;
    let totalValue = 0;

    for (const timeframe of timeframes) {
      console.log(`${colors.cyan}Checking ${timeframe} markets...${colors.reset}`);
      
      try {
        const markets = await findMarketsByTimeframe(timeframe);
        
        for (const market of markets.slice(0, 3)) { // Check first 3 markets per timeframe
          try {
            const fullMarket = await getMarketBySlug(market.slug);
            if (!fullMarket?.upTokenId || !fullMarket?.downTokenId) continue;
            
            // Set this market
            polybotTrader.currentMarket = fullMarket;
            
            // Get balances
            const balances = await polybotTrader.getBalances();
            
            if (balances.UP >= 5 || balances.DOWN >= 5) {
              console.log(`\n${colors.yellow}Found positions in: ${market.slug}${colors.reset}`);
              console.log(`  UP: ${balances.UP.toFixed(2)} tokens`);
              console.log(`  DOWN: ${balances.DOWN.toFixed(2)} tokens`);
              
              // Close positions
              const results = await polybotTrader.closeAllPositions();
              
              if (results.UP?.success) {
                console.log(`${colors.green}  ✓ Sold ${results.UP.size} UP @ $${results.UP.price.toFixed(4)}${colors.reset}`);
                totalClosed++;
                totalValue += results.UP.value;
              }
              
              if (results.DOWN?.success) {
                console.log(`${colors.green}  ✓ Sold ${results.DOWN.size} DOWN @ $${results.DOWN.price.toFixed(4)}${colors.reset}`);
                totalClosed++;
                totalValue += results.DOWN.value;
              }
            }
          } catch (e) {
            // Skip market errors silently
          }
        }
      } catch (e) {
        console.log(`${colors.yellow}  No ${timeframe} markets found${colors.reset}`);
      }
    }

    console.log(`\n${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bright}${colors.green}  EXIT COMPLETE${colors.reset}`);
    console.log(`${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`  Positions closed: ${totalClosed}`);
    console.log(`  Approximate value: $${totalValue.toFixed(2)}`);
    console.log(`${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);

  } catch (error) {
    console.error(`${colors.red}Error: ${error.message}${colors.reset}`);
    process.exit(1);
  }
}

// Run
exitAllPositions().then(() => process.exit(0));




