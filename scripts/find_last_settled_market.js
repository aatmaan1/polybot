#!/usr/bin/env node
/**
 * Find the last BTC-15m market that was settled on-chain
 * and determine settlement timing
 */

const axios = require('axios');
const { ethers } = require('ethers');

const CONDITIONAL_TOKENS = '0xCeAfDD6bc0bEF976fdCd1112955828E00543c0Ce';
const provider = new ethers.JsonRpcProvider('https://polygon-rpc.com/');

const iface = new ethers.Interface([
  'function payoutDenominator(bytes32 conditionId) view returns (uint256)'
]);

async function checkSettlement(conditionId) {
  const data = iface.encodeFunctionData('payoutDenominator', [conditionId]);
  
  try {
    const result = await provider.call({
      to: CONDITIONAL_TOKENS,
      data: data
    });
    
    if (result === '0x' || result === '0x0' || result === '0x0000000000000000000000000000000000000000000000000000000000000000') {
      return { settled: false, payoutDenom: 0n };
    }
    
    const payoutDenom = BigInt(result);
    return { settled: payoutDenom === 1n, payoutDenom };
  } catch (error) {
    return { settled: false, error: error.message };
  }
}

async function findLastSettledMarket() {
  console.log('🔍 Finding Last Settled BTC-15m Market\n');
  console.log('='.repeat(70));
  console.log('');
  
  console.log('Fetching BTC-15m markets from Polymarket API...');
  
  let allMarkets = [];
  let page = 0;
  const limit = 100;
  
  // Fetch multiple pages of markets
  while (page < 10) { // Check up to 10 pages (1000 markets)
    try {
      const response = await axios.get('https://gamma-api.polymarket.com/markets', {
        params: {
          active: false,
          limit: limit,
          offset: page * limit
        }
      });
      
      if (!response.data || response.data.length === 0) {
        break;
      }
      
      // Filter for BTC-15m markets
      const btc15mMarkets = response.data.filter(m => 
        m.slug && 
        m.slug.includes('btc-updown-15m') && 
        m.conditionId &&
        m.endDate
      );
      
      allMarkets = allMarkets.concat(btc15mMarkets);
      
      console.log(`  Page ${page + 1}: Found ${btc15mMarkets.length} BTC-15m markets (${response.data.length} total)`);
      
      if (response.data.length < limit) {
        break; // Last page
      }
      
      page++;
    } catch (error) {
      console.error(`  Error fetching page ${page + 1}:`, error.message);
      break;
    }
  }
  
  console.log(`\n✅ Total BTC-15m markets found: ${allMarkets.length}\n`);
  
  if (allMarkets.length === 0) {
    console.log('❌ No BTC-15m markets found');
    return;
  }
  
  // Sort by end date (most recent first)
  allMarkets.sort((a, b) => {
    const dateA = new Date(a.endDate || a.endDateIso);
    const dateB = new Date(b.endDate || b.endDateIso);
    return dateB - dateA;
  });
  
  console.log('Checking settlement status (this may take a while)...\n');
  console.log('='.repeat(70));
  
  const now = new Date();
  let settledMarkets = [];
  let checkedCount = 0;
  
  // Check markets in batches
  for (let i = 0; i < allMarkets.length; i++) {
    const market = allMarkets[i];
    checkedCount++;
    
    if (checkedCount % 10 === 0) {
      process.stdout.write(`  Checked ${checkedCount}/${allMarkets.length} markets...\r`);
    }
    
    const endDate = new Date(market.endDate || market.endDateIso);
    const minutesAgo = Math.floor((now - endDate) / 60000);
    
    // Skip markets that ended less than 5 minutes ago (too recent)
    if (minutesAgo < 5) {
      continue;
    }
    
    const settlementStatus = await checkSettlement(market.conditionId);
    
    if (settlementStatus.settled) {
      settledMarkets.push({
        market: market,
        endDate: endDate,
        minutesAgo: minutesAgo,
        settlementTime: minutesAgo // Approximate settlement time
      });
      
      console.log(`\n✅ Found settled market #${settledMarkets.length}:`);
      console.log(`   Question: ${market.question || market.title}`);
      console.log(`   Slug: ${market.slug}`);
      console.log(`   Condition ID: ${market.conditionId}`);
      console.log(`   End Date: ${endDate.toLocaleString()}`);
      console.log(`   Time Since End: ~${minutesAgo} minutes (${(minutesAgo / 60).toFixed(1)} hours)`);
      console.log(`   Settlement Time: ~${minutesAgo} minutes after market end`);
      console.log('');
      
      // Stop after finding the first settled market (most recent)
      break;
    }
    
    // Small delay to avoid rate limiting
    if (checkedCount % 50 === 0) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  
  console.log('\n' + '='.repeat(70));
  console.log('📊 RESULTS');
  console.log('='.repeat(70));
  console.log('');
  
  if (settledMarkets.length === 0) {
    console.log('❌ No settled markets found in the checked markets.');
    console.log(`   Checked ${checkedCount} markets total.`);
    console.log('');
    console.log('💡 This suggests:');
    console.log('   • Settlement may take longer than expected');
    console.log('   • Markets may need to be older to be settled');
    console.log('   • Settlement might happen in batches');
    console.log('');
  } else {
    const lastSettled = settledMarkets[0]; // Most recent settled market
    
    console.log('✅ LAST SETTLED MARKET FOUND:');
    console.log('');
    console.log('Market Details:');
    console.log(`  Question: ${lastSettled.market.question || lastSettled.market.title}`);
    console.log(`  Slug: ${lastSettled.market.slug}`);
    console.log(`  Condition ID: ${lastSettled.market.conditionId}`);
    console.log(`  End Date: ${lastSettled.endDate.toLocaleString()}`);
    console.log('');
    console.log('Settlement Timing:');
    console.log(`  Time Since Market End: ~${lastSettled.minutesAgo} minutes`);
    console.log(`  Time Since Market End: ~${(lastSettled.minutesAgo / 60).toFixed(1)} hours`);
    console.log(`  Settlement Time: ~${lastSettled.minutesAgo} minutes after market end`);
    console.log('');
    
    // Calculate when it was settled
    const settlementDate = new Date(lastSettled.endDate.getTime() + lastSettled.minutesAgo * 60000);
    console.log(`  Estimated Settlement Time: ${settlementDate.toLocaleString()}`);
    console.log('');
    
    console.log('📈 Settlement Pattern:');
    console.log(`  • Markets settle approximately ${lastSettled.minutesAgo} minutes after end`);
    console.log(`  • This is about ${(lastSettled.minutesAgo / 60).toFixed(1)} hours after market end`);
    console.log('');
  }
  
  console.log('='.repeat(70));
  console.log(`Checked ${checkedCount} markets total`);
  console.log('='.repeat(70));
  console.log('');
}

findLastSettledMarket().catch((error) => {
  console.error('\n❌ Error:', error.message);
  if (error.stack) {
    console.error(error.stack);
  }
  process.exit(1);
});




