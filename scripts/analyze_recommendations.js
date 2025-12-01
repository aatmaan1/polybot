#!/usr/bin/env node
/**
 * Analyze recommendation logs
 * Provides statistics and insights from logged recommendations
 */

const recommendationLogger = require('../src/model/recommendation_logger');
const readline = require('readline');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function formatNumber(num, decimals = 2) {
  return num.toFixed(decimals);
}

function formatPercent(num) {
  return `${formatNumber(num, 1)}%`;
}

function formatCurrency(num) {
  return `$${formatNumber(num, 3)}`;
}

function printSummary(summary) {
  console.log('\n═══════════════════════════════════════════════════════════════════════');
  console.log('  RECOMMENDATION ANALYSIS SUMMARY');
  console.log('═══════════════════════════════════════════════════════════════════════\n');
  
  console.log(`Total Recommendations: ${summary.totalRecommendations}`);
  console.log(`Exited Recommendations: ${summary.exitedRecommendations}`);
  console.log(`\nOverall Performance:`);
  console.log(`  Total P&L: ${summary.totalPnL >= 0 ? '🟢' : '🔴'} ${formatCurrency(summary.totalPnL)}`);
  console.log(`  Average P&L: ${summary.avgPnL >= 0 ? '🟢' : '🔴'} ${formatCurrency(summary.avgPnL)}`);
  console.log(`  Win Rate: ${formatPercent(summary.winRate)}`);
  console.log(`  Winning Trades: ${summary.winningTrades}`);
  console.log(`  Losing Trades: ${summary.losingTrades}`);
  
  console.log(`\nBy Direction:`);
  console.log(`  UP:`);
  console.log(`    Count: ${summary.byDirection.UP.count}`);
  console.log(`    Total P&L: ${summary.byDirection.UP.totalPnL >= 0 ? '🟢' : '🔴'} ${formatCurrency(summary.byDirection.UP.totalPnL)}`);
  console.log(`    Win Rate: ${formatPercent(summary.byDirection.UP.winRate)}`);
  
  console.log(`  DOWN:`);
  console.log(`    Count: ${summary.byDirection.DOWN.count}`);
  console.log(`    Total P&L: ${summary.byDirection.DOWN.totalPnL >= 0 ? '🟢' : '🔴'} ${formatCurrency(summary.byDirection.DOWN.totalPnL)}`);
  console.log(`    Win Rate: ${formatPercent(summary.byDirection.DOWN.winRate)}`);
  
  if (summary.byTradingMode) {
    console.log(`\nBy Trading Mode:`);
    console.log(`  PAPER (Paper Trading):`);
    console.log(`    Count: ${summary.byTradingMode.PAPER.count}`);
    console.log(`    Total P&L: ${summary.byTradingMode.PAPER.totalPnL >= 0 ? '🟢' : '🔴'} ${formatCurrency(summary.byTradingMode.PAPER.totalPnL)}`);
    console.log(`    Average P&L: ${summary.byTradingMode.PAPER.avgPnL >= 0 ? '🟢' : '🔴'} ${formatCurrency(summary.byTradingMode.PAPER.avgPnL)}`);
    console.log(`    Win Rate: ${formatPercent(summary.byTradingMode.PAPER.winRate)}`);
    console.log(`    Winning Trades: ${summary.byTradingMode.PAPER.winningTrades}`);
    console.log(`    Losing Trades: ${summary.byTradingMode.PAPER.losingTrades}`);
    
    console.log(`  REAL (Live Trading):`);
    console.log(`    Count: ${summary.byTradingMode.REAL.count}`);
    console.log(`    Total P&L: ${summary.byTradingMode.REAL.totalPnL >= 0 ? '🟢' : '🔴'} ${formatCurrency(summary.byTradingMode.REAL.totalPnL)}`);
    console.log(`    Average P&L: ${summary.byTradingMode.REAL.avgPnL >= 0 ? '🟢' : '🔴'} ${formatCurrency(summary.byTradingMode.REAL.avgPnL)}`);
    console.log(`    Win Rate: ${formatPercent(summary.byTradingMode.REAL.winRate)}`);
    console.log(`    Winning Trades: ${summary.byTradingMode.REAL.winningTrades}`);
    console.log(`    Losing Trades: ${summary.byTradingMode.REAL.losingTrades}`);
  }
  
  console.log('\n═══════════════════════════════════════════════════════════════════════\n');
}

function analyzeRecommendations(startDate, endDate) {
  const summary = recommendationLogger.getSummary(startDate, endDate);
  printSummary(summary);
  
  // Additional analysis
  const entries = recommendationLogger.getAllRecommendations(startDate, endDate);
  const exited = entries.filter(e => e.performance.status === 'EXITED' || e.performance.status === 'EXPIRED');
  
  if (exited.length > 0) {
    console.log('Top Performing Recommendations:\n');
    const sorted = [...exited].sort((a, b) => (b.performance.finalPnL || 0) - (a.performance.finalPnL || 0));
    sorted.slice(0, 5).forEach((entry, idx) => {
      const rec = entry.recommendation;
      const perf = entry.performance;
      const tradingMode = entry.context?.tradingMode || 'PAPER';
      console.log(`${idx + 1}. ${rec.direction} [${tradingMode}] - Entry: ${formatPercent(perf.entryOdds * 100)}, Exit: ${formatPercent((perf.exitOdds || perf.currentOdds) * 100)}`);
      console.log(`   P&L: ${formatCurrency(perf.finalPnL)} (${formatPercent(perf.finalPnLPercent)})`);
      console.log(`   Reason: ${rec.reason || 'N/A'}\n`);
    });
    
    console.log('Worst Performing Recommendations:\n');
    const worst = [...exited].sort((a, b) => (a.performance.finalPnL || 0) - (b.performance.finalPnL || 0));
    worst.slice(0, 5).forEach((entry, idx) => {
      const rec = entry.recommendation;
      const perf = entry.performance;
      const tradingMode = entry.context?.tradingMode || 'PAPER';
      console.log(`${idx + 1}. ${rec.direction} [${tradingMode}] - Entry: ${formatPercent(perf.entryOdds * 100)}, Exit: ${formatPercent((perf.exitOdds || perf.currentOdds) * 100)}`);
      console.log(`   P&L: ${formatCurrency(perf.finalPnL)} (${formatPercent(perf.finalPnLPercent)})`);
      console.log(`   Reason: ${rec.reason || 'N/A'}\n`);
    });
  }
  
  console.log(`\nLog files location: logs/recommendations/`);
  console.log(`CSV files available for detailed analysis in Excel/Python\n`);
}

function promptDateRange() {
  rl.question('Enter start date (YYYY-MM-DD) or press Enter for all time: ', (startDate) => {
    if (startDate.trim() === '') {
      analyzeRecommendations(null, null);
      rl.close();
      return;
    }
    
    rl.question('Enter end date (YYYY-MM-DD) or press Enter for today: ', (endDate) => {
      analyzeRecommendations(startDate.trim() || null, endDate.trim() || null);
      rl.close();
    });
  });
}

// Run analysis
if (require.main === module) {
  const args = process.argv.slice(2);
  
  if (args.length >= 2) {
    // Command line arguments provided
    analyzeRecommendations(args[0], args[1]);
  } else if (args.length === 1) {
    // Single date provided (start date)
    analyzeRecommendations(args[0], null);
  } else {
    // Interactive mode
    promptDateRange();
  }
}

module.exports = { analyzeRecommendations };

