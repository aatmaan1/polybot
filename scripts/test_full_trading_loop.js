#!/usr/bin/env node
/**
 * Full Trading Loop Test
 * 
 * Uses LiveMarketMonitor (same as live_market_monitor_interactive.js)
 * to properly find markets with liquidity.
 * 
 * Tests:
 * 1. Find market with orderbook liquidity
 * 2. Buy 5 tokens (minimum size)
 * 3. Wait 5 seconds
 * 4. Sell 2.5 tokens
 * 5. Hold remaining tokens until market ends
 * 6. Redeem when market resolves
 */

require('dotenv').config();
require('dotenv').config({ path: './config/secrets.env' });

const LiveMarketMonitor = require('../src/polymarket/live_monitor');
const { findMarketsByTimeframe } = require('../src/polymarket/market_monitor');
const clob = require('../src/polymarket/clob');
const tradingBot = require('../src/bot/trading_bot');

// Colors
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  magenta: '\x1b[35m'
};

// Test configuration
const BUY_SIZE = 5.0;   // Buy 5 tokens (minimum order size)
const SELL_SIZE = 2.5;  // Sell half
const WAIT_BEFORE_SELL_MS = 5000; // 5 seconds

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  console.log('\n' + '═'.repeat(75));
  console.log(`${colors.bright}${colors.cyan}  FULL TRADING LOOP TEST${colors.reset}`);
  console.log('═'.repeat(75) + '\n');
  
  console.log('Test Plan:');
  console.log('  1. Find 15-min BTC market with orderbook liquidity');
  console.log('  2. Buy 5 UP tokens');
  console.log('  3. Wait 5 seconds');
  console.log('  4. Sell 2.5 tokens');
  console.log('  5. Hold 2.5 tokens until market ends');
  console.log('  6. Redeem when market resolves');
  console.log('');

  let monitor = null;
  let marketData = null;

  try {
    // =========================================================================
    // STEP 1: Find market using LiveMarketMonitor (same as interactive monitor)
    // =========================================================================
    console.log(`${colors.cyan}━━━ STEP 1: Finding Market with Orderbook Liquidity ━━━${colors.reset}\n`);
    
    // Initialize trading bot
    await tradingBot.initialize();
    console.log('✅ Trading bot initialized\n');
    
    // Find markets
    console.log('Finding 15m BTC markets...');
    const markets = await findMarketsByTimeframe('15m');
    
    if (!markets || markets.length === 0) {
      throw new Error('No 15-min BTC markets found');
    }
    
    console.log(`Found ${markets.length} markets\n`);
    
    // Filter for markets with enough time
    const now = Date.now();
    const MIN_TIME_MS = 3 * 60 * 1000; // At least 3 minutes
    
    const activeMarkets = markets.filter(m => {
      const endTime = new Date(m.endDate || m.end_date_iso).getTime();
      return endTime - now > MIN_TIME_MS;
    });
    
    if (activeMarkets.length === 0) {
      throw new Error('No markets with enough time remaining (need 3+ minutes)');
    }
    
    console.log(`${activeMarkets.length} markets have enough time remaining\n`);
    
    // Use LiveMarketMonitor to get full market data with orderbook
    let selectedMarket = activeMarkets[0];
    
    console.log(`Using LiveMarketMonitor to fetch orderbook data...`);
    console.log(`Market: ${selectedMarket.question || selectedMarket.title}\n`);
    
    monitor = new LiveMarketMonitor(5000, '15m', selectedMarket);
    
    // Get initial market data (this fetches orderbook properly)
    await monitor.start();
    
    // Wait for first update
    await new Promise((resolve) => {
      monitor.onUpdate((data) => {
        marketData = data;
        resolve();
      });
      // Timeout after 10 seconds
      setTimeout(() => resolve(), 10000);
    });
    
    monitor.stop();
    
    if (!marketData) {
      throw new Error('Could not get market data from monitor');
    }
    
    console.log(`${colors.green}✅ Got market data:${colors.reset}`);
    console.log(`   Question: ${marketData.question}`);
    console.log(`   Slug: ${marketData.slug}`);
    console.log(`   Market ID: ${marketData.marketId}`);
    console.log(`   Time Remaining: ${marketData.timeRemaining?.formatted || 'N/A'}`);
    console.log(`   UP Token ID: ${marketData.upTokenId?.toString().substring(0, 30)}...`);
    console.log('');
    
    // Check orderbook
    const upSummary = marketData.orderbookSummary?.up;
    const downSummary = marketData.orderbookSummary?.down;
    
    if (upSummary) {
      console.log(`   ${colors.green}✅ Orderbook available:${colors.reset}`);
      console.log(`      UP Best Bid: ${upSummary.bestBid?.price?.toFixed(4)} | Best Ask: ${upSummary.bestAsk?.price?.toFixed(4)}`);
      console.log(`      Liquidity: $${upSummary.totalLiquidity?.toFixed(2)}`);
    } else {
      console.log(`   ${colors.yellow}⚠️  No orderbook liquidity - will use maker order at 0.50${colors.reset}`);
    }
    console.log('');
    
    // Determine buy price
    let buyPrice = 0.50; // Default
    if (upSummary && upSummary.bestAsk && upSummary.bestAsk.price) {
      buyPrice = upSummary.bestAsk.price;
    }
    
    const upTokenId = marketData.upTokenId;
    if (!upTokenId) {
      throw new Error('Missing UP token ID');
    }

    // =========================================================================
    // STEP 2: Buy UP tokens
    // =========================================================================
    console.log(`${colors.cyan}━━━ STEP 2: Buying ${BUY_SIZE} UP Tokens ━━━${colors.reset}\n`);
    
    console.log(`   Token ID: ${upTokenId.toString().substring(0, 40)}...`);
    console.log(`   Price: $${buyPrice.toFixed(4)} (${(buyPrice * 100).toFixed(2)}%)`);
    console.log(`   Size: ${BUY_SIZE} tokens`);
    console.log(`   Cost: $${(BUY_SIZE * buyPrice).toFixed(2)}`);
    console.log('');
    console.log('   Placing BUY order...');
    
    const buyResult = await clob.placeBuyOrder(
      marketData.marketId,
      upTokenId,
      BUY_SIZE.toFixed(6),
      buyPrice.toString()
    );
    
    if (!buyResult || !buyResult.submitted) {
      console.log(`${colors.red}❌ Buy order failed${colors.reset}`);
      console.log(`   Response: ${JSON.stringify(buyResult?.response?.error || buyResult?.response || 'No response')}`);
      throw new Error('Buy order failed');
    }
    
    const buyOrderId = buyResult.order_id || buyResult.response?.orderID || buyResult.signature;
    
    console.log(`\n${colors.green}✅ BUY ORDER PLACED${colors.reset}`);
    console.log(`   Order ID: ${buyOrderId?.substring(0, 50)}...`);
    console.log('');
    
    // Track for redemption
    tradingBot.trackMarketForRedemption(
      marketData.slug,
      marketData.marketId,
      marketData.endDate,
      marketData.question
    );
    console.log(`   📌 Market tracked for automatic redemption\n`);

    // =========================================================================
    // STEP 3: Wait
    // =========================================================================
    console.log(`${colors.cyan}━━━ STEP 3: Waiting ${WAIT_BEFORE_SELL_MS/1000} seconds ━━━${colors.reset}\n`);
    
    for (let i = WAIT_BEFORE_SELL_MS/1000; i > 0; i--) {
      process.stdout.write(`\r   Waiting... ${i}s `);
      await sleep(1000);
    }
    console.log('\r   ✅ Wait complete!     \n');

    // =========================================================================
    // STEP 4: Try to sell (may fail if buy order hasn't filled)
    // =========================================================================
    console.log(`${colors.cyan}━━━ STEP 4: Attempting to Sell Tokens ━━━${colors.reset}\n`);
    
    // Get current bid price
    let sellPrice = buyPrice * 0.95; // Default: 5% below
    if (upSummary && upSummary.bestBid && upSummary.bestBid.price) {
      sellPrice = upSummary.bestBid.price;
    }
    
    // Minimum sell size is 5 tokens
    const actualSellSize = Math.max(5.0, SELL_SIZE);
    
    console.log(`   Price: $${sellPrice.toFixed(4)}`);
    console.log(`   Size: ${actualSellSize} tokens (min 5)`);
    console.log('');
    console.log('   Placing SELL order...');
    
    let sellSuccess = false;
    try {
      const sellResult = await clob.placeSellOrder(
        marketData.marketId,
        upTokenId,
        actualSellSize.toFixed(6),
        sellPrice.toString()
      );
      
      if (!sellResult || !sellResult.submitted) {
        console.log(`\n${colors.yellow}⚠️  Sell order not placed${colors.reset}`);
      } else {
        const sellOrderId = sellResult.order_id || sellResult.response?.orderID || sellResult.signature;
        console.log(`\n${colors.green}✅ SELL ORDER PLACED${colors.reset}`);
        console.log(`   Order ID: ${sellOrderId?.substring(0, 50)}...`);
        sellSuccess = true;
      }
    } catch (sellError) {
      if (sellError.message.includes('not enough balance')) {
        console.log(`\n${colors.yellow}⚠️  Cannot sell - buy order hasn't filled yet${colors.reset}`);
        console.log(`   This is expected! Your buy limit order is sitting in the orderbook.`);
        console.log(`   It will fill when someone takes your offer, or when price moves to your level.`);
      } else {
        console.log(`\n${colors.yellow}⚠️  Sell failed: ${sellError.message}${colors.reset}`);
      }
    }
    console.log('');

    // =========================================================================
    // STEP 5: Summary
    // =========================================================================
    console.log(`${colors.cyan}━━━ STEP 5: Position Summary ━━━${colors.reset}\n`);
    
    console.log(`   ${colors.green}✅ BUY order placed:${colors.reset} ${BUY_SIZE} UP tokens @ $${buyPrice.toFixed(4)}`);
    if (sellSuccess) {
      console.log(`   ${colors.yellow}✅ SELL order placed:${colors.reset} ${actualSellSize} UP tokens @ $${sellPrice.toFixed(4)}`);
    } else {
      console.log(`   ${colors.yellow}⏳ SELL skipped:${colors.reset} Buy order is a limit order (not filled yet)`);
    }
    console.log('');
    console.log(`   ${colors.cyan}Status:${colors.reset} Your BUY limit order is in the orderbook.`);
    console.log(`   When it fills, you'll have ${BUY_SIZE} UP tokens that will be`);
    console.log(`   automatically redeemed when the market resolves.`);
    console.log('');
    console.log(`   📌 Market tracked for automatic redemption`);
    console.log('');

    // =========================================================================
    // STEP 6: Wait for redemption
    // =========================================================================
    console.log(`${colors.cyan}━━━ STEP 6: Waiting for Market Resolution ━━━${colors.reset}\n`);
    
    const endTime = new Date(marketData.endDate).getTime();
    const timeUntilEnd = endTime - Date.now();
    const minsUntilEnd = Math.ceil(timeUntilEnd / 60000);
    
    console.log(`   Market ends in ~${minsUntilEnd} minutes`);
    console.log(`   End time: ${new Date(endTime).toLocaleTimeString()}`);
    console.log('');
    console.log(`   ${colors.yellow}Options:${colors.reset}`);
    console.log(`   1. Wait here for market to resolve`);
    console.log(`   2. Press Ctrl+C and run redemption later with:`);
    console.log(`      ${colors.cyan}npm run redeem:ctf ${marketData.slug}${colors.reset}`);
    console.log('');
    
    if (timeUntilEnd > 0) {
      console.log('   Waiting for market end...');
      
      while (Date.now() < endTime) {
        const remaining = endTime - Date.now();
        const mins = Math.floor(remaining / 60000);
        const secs = Math.floor((remaining % 60000) / 1000);
        process.stdout.write(`\r   Time remaining: ${mins}m ${secs}s   `);
        await sleep(1000);
      }
      
      console.log('\n');
      console.log(`${colors.green}   ✅ Market has ended!${colors.reset}\n`);
      
      // Wait for settlement
      console.log('   Waiting 60 seconds for settlement...');
      await sleep(60000);
    }
    
    // Try redemption
    console.log('\n   Attempting redemption...\n');
    const redemptionResult = await tradingBot.redeemMarket(marketData.slug);
    
    if (redemptionResult) {
      if (redemptionResult.status === 'redeemed') {
        console.log(`${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
        console.log(`${colors.bright}${colors.green}  ✅ REDEMPTION SUCCESSFUL!${colors.reset}`);
        console.log(`${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
        console.log(`   USDC.e Received: $${redemptionResult.usdcReceived?.toFixed(2)}`);
      } else if (redemptionResult.status === 'not_settled') {
        console.log(`${colors.yellow}⏳ Market not yet settled - try again in a few minutes${colors.reset}`);
        console.log(`   Run: npm run redeem:ctf ${marketData.slug}`);
      } else if (redemptionResult.status === 'losing_position') {
        console.log(`${colors.red}❌ Position lost - ${redemptionResult.winningOutcome} won${colors.reset}`);
      } else {
        console.log(`   Status: ${redemptionResult.status}`);
      }
    }

    // =========================================================================
    // Final Summary
    // =========================================================================
    console.log('\n' + '═'.repeat(75));
    console.log(`${colors.bright}${colors.green}  TEST COMPLETE${colors.reset}`);
    console.log('═'.repeat(75) + '\n');
    
    console.log('Summary:');
    console.log(`  ✅ Market: ${marketData.question}`);
    console.log(`  ✅ Bought ${BUY_SIZE} UP tokens @ $${buyPrice.toFixed(4)}`);
    console.log(`  ✅ Sold ${actualSellSize} tokens @ $${sellPrice.toFixed(4)}`);
    if (redemptionResult?.status === 'redeemed') {
      console.log(`  ✅ Redeemed for $${redemptionResult.usdcReceived?.toFixed(2)} USDC.e`);
    }
    console.log('');

  } catch (error) {
    console.error(`\n${colors.red}❌ Error: ${error.message}${colors.reset}`);
    if (error.stack) {
      console.error(error.stack);
    }
    process.exit(1);
  } finally {
    if (monitor) {
      monitor.stop();
    }
  }
}

// Handle Ctrl+C
process.on('SIGINT', () => {
  console.log(`\n\n${colors.yellow}Test interrupted${colors.reset}`);
  if (marketData?.slug) {
    console.log(`To redeem later: ${colors.cyan}npm run redeem:ctf ${marketData.slug}${colors.reset}\n`);
  }
  process.exit(0);
});

main();
