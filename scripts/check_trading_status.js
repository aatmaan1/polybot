#!/usr/bin/env node
/**
 * Check trading status and diagnose why trades might not be executing
 */

const { getConfig, isTradingEnabled, getSecret } = require('../src/utils/config');
const clob = require('../src/polymarket/clob');

async function checkTradingStatus() {
  console.log('\n═══════════════════════════════════════════════════════════════════════');
  console.log('  TRADING STATUS DIAGNOSTIC');
  console.log('═══════════════════════════════════════════════════════════════════════\n');

  // 1. Check if trading is enabled
  console.log('1. Trading Configuration:');
  const config = getConfig();
  const tradingEnabled = isTradingEnabled();
  console.log(`   Trading Enabled: ${tradingEnabled ? '✅ YES' : '❌ NO'}`);
  console.log(`   Bet Size: $${config.trading.betSize}`);
  console.log(`   Max Positions Per Market: ${config.trading.maxPositionsPerMarket}`);
  console.log(`   Stop Loss: ${(config.trading.stopLossThreshold * 100).toFixed(0)}%`);
  console.log(`   Take Profit: ${(config.trading.takeProfitThreshold * 100).toFixed(0)}%\n`);

  if (!tradingEnabled) {
    console.log('⚠️  WARNING: Trading is DISABLED in config/default.json');
    console.log('   To enable trading, set "trading.enabled": true\n');
  }

  // 2. Check private key
  console.log('2. Private Key Configuration:');
  const privateKey = getSecret('privateKey');
  if (!privateKey || privateKey.trim() === '') {
    console.log('   ❌ Private Key: NOT SET');
    console.log('   ⚠️  You need to set PRIVATE_KEY in .env or config/secrets.env\n');
  } else {
    const keyPreview = privateKey.substring(0, 10) + '...' + privateKey.substring(privateKey.length - 6);
    console.log(`   ✅ Private Key: ${keyPreview}`);
    
    // Validate format
    if (!privateKey.startsWith('0x') || privateKey.length !== 66) {
      console.log('   ⚠️  WARNING: Private key format may be invalid');
      console.log('   Expected: 0x followed by 64 hex characters\n');
    } else {
      console.log('   ✅ Format: Valid\n');
    }
  }

  // 3. Check CLOB initialization
  console.log('3. CLOB Client Status:');
  try {
    await clob.initialize();
    console.log('   ✅ CLOB Client: Initialized');
    console.log(`   ✅ CLOB Initialized Flag: ${clob.initialized ? 'YES' : 'NO'}`);
    
    // Try to get wallet address
    if (clob.client && clob.client.signer) {
      try {
        const address = await clob.client.signer.getAddress();
        console.log(`   ✅ Wallet Address: ${address}`);
      } catch (e) {
        console.log(`   ⚠️  Could not get wallet address: ${e.message}`);
      }
    }
    console.log('');
  } catch (error) {
    console.log(`   ❌ CLOB Initialization Failed: ${error.message}`);
    console.log('   ⚠️  This will prevent trades from executing\n');
  }

  // 4. Check if we can query orders
  console.log('4. Order Query Test:');
  try {
    const openOrders = await clob.getOpenOrders();
    console.log(`   ✅ Can Query Orders: YES`);
    console.log(`   📊 Current Open Orders: ${openOrders.length}`);
    if (openOrders.length > 0) {
      console.log('   Recent orders:');
      openOrders.slice(0, 5).forEach((order, idx) => {
        console.log(`     ${idx + 1}. Order ID: ${order.id || order.order_id || 'N/A'}`);
        console.log(`        Side: ${order.side || 'N/A'}, Size: ${order.size || 'N/A'}, Price: ${order.price || 'N/A'}`);
      });
    }
    console.log('');
  } catch (error) {
    console.log(`   ❌ Cannot Query Orders: ${error.message}\n`);
  }

  // 5. Summary and recommendations
  console.log('═══════════════════════════════════════════════════════════════════════');
  console.log('  SUMMARY & RECOMMENDATIONS');
  console.log('═══════════════════════════════════════════════════════════════════════\n');

  const issues = [];
  const warnings = [];

  if (!tradingEnabled) {
    issues.push('Trading is disabled in config/default.json');
  }

  if (!privateKey || privateKey.trim() === '') {
    issues.push('Private key is not set');
  }

  if (!clob.initialized) {
    issues.push('CLOB client is not initialized');
  }

  if (issues.length === 0) {
    console.log('✅ All checks passed! Trading should be working.\n');
    console.log('If trades still aren\'t appearing:');
    console.log('  1. Check bot logs for error messages');
    console.log('  2. Verify you have sufficient balance in your Polygon wallet');
    console.log('  3. Check if orders are being placed but not filled (check open orders)');
    console.log('  4. Verify the market you\'re trading has sufficient liquidity\n');
  } else {
    console.log('❌ Issues Found:\n');
    issues.forEach((issue, idx) => {
      console.log(`   ${idx + 1}. ${issue}`);
    });
    console.log('\n⚠️  Fix these issues before trading will work.\n');
  }

  if (warnings.length > 0) {
    console.log('⚠️  Warnings:\n');
    warnings.forEach((warning, idx) => {
      console.log(`   ${idx + 1}. ${warning}`);
    });
    console.log('');
  }
}

// Run diagnostic
if (require.main === module) {
  checkTradingStatus().catch(error => {
    console.error('Error running diagnostic:', error);
    process.exit(1);
  });
}

module.exports = { checkTradingStatus };




