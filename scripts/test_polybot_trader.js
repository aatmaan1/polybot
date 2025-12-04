#!/usr/bin/env node
/**
 * Test script for PolybotTrader
 * Demonstrates the full trading loop: buy, sell, monitor, redeem
 */

const trader = require('../src/bot/polybot-trader');

const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  bright: '\x1b[1m'
};

async function main() {
  console.log('\n' + '═'.repeat(70));
  console.log(colors.bright + colors.cyan + '  POLYBOT TRADER TEST' + colors.reset);
  console.log('═'.repeat(70) + '\n');

  try {
    // 1. Initialize
    console.log(colors.cyan + '1. Initializing trader...' + colors.reset);
    await trader.initialize();
    console.log(colors.green + '   ✅ Trader initialized\n' + colors.reset);

    // 2. Set market (find 15-min market with liquidity)
    console.log(colors.cyan + '2. Finding market with liquidity...' + colors.reset);
    const market = await trader.setMarket('15m');
    console.log(colors.green + '   ✅ Market set: ' + market.question + colors.reset);
    console.log('   Slug: ' + market.slug + '\n');

    // 3. Check current balances
    console.log(colors.cyan + '3. Current balances:' + colors.reset);
    const balances = await trader.getBalances();
    console.log('   UP tokens:   ' + balances.UP);
    console.log('   DOWN tokens: ' + balances.DOWN + '\n');

    // 4. Execute trades based on signal
    console.log(colors.cyan + '4. Executing trades...' + colors.reset);
    
    // Example: Buy UP based on signal
    console.log('\n   --- BUY UP ---');
    try {
      const buyUp = await trader.executeSignal('UP', 'BUY', 5);
      console.log(colors.green + `   ✅ Bought ${buyUp.size} UP @ $${buyUp.price}` + colors.reset);
    } catch (e) {
      console.log(colors.red + '   ❌ ' + e.message + colors.reset);
    }

    await new Promise(r => setTimeout(r, 3000));

    // Example: Buy DOWN based on signal
    console.log('\n   --- BUY DOWN ---');
    try {
      const buyDown = await trader.executeSignal('DOWN', 'BUY', 5);
      console.log(colors.green + `   ✅ Bought ${buyDown.size} DOWN @ $${buyDown.price}` + colors.reset);
    } catch (e) {
      console.log(colors.red + '   ❌ ' + e.message + colors.reset);
    }

    await new Promise(r => setTimeout(r, 3000));

    // 5. Check updated balances
    console.log('\n' + colors.cyan + '5. Updated balances:' + colors.reset);
    const newBalances = await trader.getBalances();
    console.log('   UP tokens:   ' + newBalances.UP);
    console.log('   DOWN tokens: ' + newBalances.DOWN);

    // 6. Sell partial positions
    console.log('\n' + colors.cyan + '6. Selling partial positions...' + colors.reset);
    
    if (newBalances.UP >= 5) {
      console.log('\n   --- SELL UP ---');
      try {
        const sellUp = await trader.executeSignal('UP', 'SELL', Math.floor(newBalances.UP / 2));
        console.log(colors.green + `   ✅ Sold ${sellUp.size} UP @ $${sellUp.price}` + colors.reset);
      } catch (e) {
        console.log(colors.red + '   ❌ ' + e.message + colors.reset);
      }
    }

    await new Promise(r => setTimeout(r, 3000));

    if (newBalances.DOWN >= 5) {
      console.log('\n   --- SELL DOWN ---');
      try {
        const sellDown = await trader.executeSignal('DOWN', 'SELL', Math.floor(newBalances.DOWN / 2));
        console.log(colors.green + `   ✅ Sold ${sellDown.size} DOWN @ $${sellDown.price}` + colors.reset);
      } catch (e) {
        console.log(colors.red + '   ❌ ' + e.message + colors.reset);
      }
    }

    // 7. Final status
    console.log('\n' + colors.cyan + '7. Final status:' + colors.reset);
    const status = await trader.getStatus();
    console.log('   Market:', status.market);
    console.log('   UP tokens:', status.balances.UP);
    console.log('   DOWN tokens:', status.balances.DOWN);
    console.log('   Market ended:', status.marketEnded);
    console.log('   Market settled:', status.marketSettled);

    // 8. Summary
    console.log('\n' + '═'.repeat(70));
    console.log(colors.bright + colors.green + '  TRADING COMPLETE' + colors.reset);
    console.log('═'.repeat(70));
    console.log('\n  Positions held for redemption:');
    console.log('    UP tokens:   ' + status.balances.UP);
    console.log('    DOWN tokens: ' + status.balances.DOWN);
    console.log('\n  To monitor and auto-redeem when market ends:');
    console.log('    await trader.monitorAndRedeem()');
    console.log('\n  Or manually redeem after market settles:');
    console.log('    npm run redeem:ctf ' + market.slug);
    console.log('\n' + '═'.repeat(70) + '\n');

  } catch (error) {
    console.error(colors.red + '\n❌ Error: ' + error.message + colors.reset);
    if (error.stack) {
      console.error(error.stack.substring(0, 500));
    }
    process.exit(1);
  }
}

main();




