#!/usr/bin/env node
/**
 * POLYBOT-MINDV1 Backtesting Framework
 * 
 * Tests the trading model against historical market data to evaluate performance.
 * 
 * Metrics tracked:
 * - Total trades
 * - Win rate
 * - Average P&L per trade
 * - Max drawdown
 * - Sharpe-like ratio
 * - Best/worst trades
 */

const fs = require('fs');
const path = require('path');

// Allow selecting model version via command line
const modelVersion = process.argv[2] || 'v1';
let modelPath;
if (modelVersion === 'v11') {
  modelPath = '../src/model/polybot_mindv11';
} else if (modelVersion === 'v10') {
  modelPath = '../src/model/polybot_mindv10';
} else if (modelVersion === 'v9') {
  modelPath = '../src/model/polybot_mindv9';
} else if (modelVersion === 'v8') {
  modelPath = '../src/model/polybot_mindv8';
} else if (modelVersion === 'v7') {
  modelPath = '../src/model/polybot_mindv7';
} else if (modelVersion === 'v6') {
  modelPath = '../src/model/polybot_mindv6';
} else if (modelVersion === 'v5') {
  modelPath = '../src/model/polybot_mindv5';
} else if (modelVersion === 'v4') {
  modelPath = '../src/model/polybot_mindv4';
} else if (modelVersion === 'v3') {
  modelPath = '../src/model/polybot_mindv3';
} else if (modelVersion === 'v2') {
  modelPath = '../src/model/polybot_mindv2';
} else {
  modelPath = '../src/model/polybot_mindv1';
}

const { SignalGenerator } = require(modelPath);

const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  magenta: '\x1b[35m',
  dim: '\x1b[2m'
};

// Configuration
const MARKET_DATA_DIR = path.join(__dirname, '../logs/market_data');
const INITIAL_BANKROLL = 1000; // $1000 starting capital
const POSITION_SIZE_PERCENT = 0.10; // 10% per trade
const COMMISSION_PERCENT = 0.001; // 0.1% commission per trade

/**
 * Parse a single CSV file into array of snapshots
 */
function parseCSVFile(filepath) {
  try {
    const content = fs.readFileSync(filepath, 'utf-8');
    const lines = content.trim().split('\n');
    
    if (lines.length < 2) return [];
    
    const headers = lines[0].split(',');
    const data = [];
    
    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(',');
      const row = {};
      
      for (let j = 0; j < Math.min(headers.length, values.length); j++) {
        const header = headers[j];
        const value = values[j];
        
        // Skip complex JSON fields
        if (header.includes('JSON') || header.includes('orderbook')) {
          continue;
        }
        
        // Try to parse as number
        const num = parseFloat(value);
        row[header] = isNaN(num) ? value : num;
      }
      
      // Validate essential fields
      if (row.oddsUp > 0 && row.oddsUp < 1.1 && 
          row.timeRemainingMinutes >= 0 && row.timeRemainingMinutes < 30) {
        data.push(row);
      }
    }
    
    return data;
  } catch (error) {
    console.error(`Error parsing ${filepath}:`, error.message);
    return [];
  }
}

/**
 * Load all market data from directory
 */
function loadAllMarketData() {
  const allData = [];
  
  if (!fs.existsSync(MARKET_DATA_DIR)) {
    console.error(`Market data directory not found: ${MARKET_DATA_DIR}`);
    return allData;
  }
  
  const dateDirs = fs.readdirSync(MARKET_DATA_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .sort();
  
  for (const dateDir of dateDirs) {
    const datePath = path.join(MARKET_DATA_DIR, dateDir);
    const csvFiles = fs.readdirSync(datePath)
      .filter(f => f.endsWith('.csv') && !f.includes('orderbook'));
    
    for (const csvFile of csvFiles) {
      const filepath = path.join(datePath, csvFile);
      const marketSlug = csvFile.replace('.csv', '');
      const snapshots = parseCSVFile(filepath);
      
      if (snapshots.length > 0) {
        allData.push({
          marketSlug,
          date: dateDir,
          snapshots: snapshots.sort((a, b) => a.timestamp - b.timestamp)
        });
      }
    }
  }
  
  return allData;
}

/**
 * Simulate a single trade
 */
function simulateTrade(entry, exitSnapshots, direction, entryOdds) {
  // Find exit point based on model rules
  const generator = new SignalGenerator();
  
  const position = {
    direction,
    entryOdds,
    stopLoss: direction === 'UP' ? 0.5 : 0.5
  };
  
  let exitSnapshot = null;
  let exitReason = null;
  
  for (const snapshot of exitSnapshots) {
    const exitSignal = generator.checkExitSignal(position, snapshot);
    
    if (exitSignal.shouldExit) {
      exitSnapshot = snapshot;
      exitReason = exitSignal.reason;
      break;
    }
  }
  
  // If no exit signal, use last snapshot (market expired)
  if (!exitSnapshot && exitSnapshots.length > 0) {
    exitSnapshot = exitSnapshots[exitSnapshots.length - 1];
    exitReason = 'Market expired';
  }
  
  if (!exitSnapshot) {
    return null;
  }
  
  // Calculate P&L
  const exitOdds = direction === 'UP' ? exitSnapshot.oddsUp : (1 - exitSnapshot.oddsUp);
  const pnl = exitOdds - entryOdds;
  const pnlPercent = (pnl / entryOdds) * 100;
  
  // Determine if trade was a win
  // A trade is a "win" if the final odds moved in our favor
  // For binary options, we win if odds went to 1 (100%) for our direction
  const finalOdds = direction === 'UP' ? exitSnapshot.oddsUp : (1 - exitSnapshot.oddsUp);
  const isWin = finalOdds > entryOdds;
  
  // Estimate actual profit based on final outcome
  // If market expired with odds > 0.9, likely won
  // If market expired with odds < 0.1, likely lost
  let actualProfit = 0;
  if (exitSnapshot.timeRemainingMinutes <= 0.5) {
    // Market likely settled
    if (finalOdds > 0.9) {
      actualProfit = (1 - entryOdds); // Won: payout is 1, minus entry cost
    } else if (finalOdds < 0.1) {
      actualProfit = -entryOdds; // Lost: lose entry cost
    } else {
      actualProfit = pnl; // Uncertain - use mark-to-market
    }
  } else {
    actualProfit = pnl; // Exited early - use mark-to-market
  }
  
  return {
    direction,
    entryOdds,
    exitOdds,
    pnl,
    pnlPercent,
    actualProfit,
    isWin,
    exitReason,
    entryTime: entry.timeRemainingMinutes,
    exitTime: exitSnapshot.timeRemainingMinutes,
    holdDuration: entry.timeRemainingMinutes - exitSnapshot.timeRemainingMinutes
  };
}

/**
 * Run backtest on a single market
 */
function backtestMarket(market, generator) {
  const trades = [];
  const snapshots = market.snapshots;
  
  if (snapshots.length < 10) {
    return trades; // Not enough data
  }
  
  let inPosition = false;
  let positionDirection = null;
  let positionEntryOdds = null;
  let positionEntryIndex = null;
  
  for (let i = 0; i < snapshots.length; i++) {
    const snapshot = snapshots[i];
    
    // Skip invalid data
    if (!snapshot.oddsUp || snapshot.oddsUp <= 0 || snapshot.oddsUp >= 1) {
      continue;
    }
    
    if (!inPosition) {
      // Look for entry signal
      const signal = generator.generateSignal(snapshot);
      
      if (signal.direction && signal.confidence >= 0.6) {
        inPosition = true;
        positionDirection = signal.direction;
        positionEntryOdds = signal.entryPrice || 
          (signal.direction === 'UP' ? snapshot.oddsUp : (1 - snapshot.oddsUp));
        positionEntryIndex = i;
      }
    } else {
      // Check for exit
      const position = {
        direction: positionDirection,
        entryOdds: positionEntryOdds,
        stopLoss: 0.5
      };
      
      const exitSignal = generator.checkExitSignal(position, snapshot);
      
      if (exitSignal.shouldExit || i === snapshots.length - 1) {
        // Calculate trade result
        const exitOdds = positionDirection === 'UP' 
          ? snapshot.oddsUp 
          : (1 - snapshot.oddsUp);
        
        const pnl = exitOdds - positionEntryOdds;
        const pnlPercent = (pnl / positionEntryOdds) * 100;
        
        // Determine win/loss based on final outcome
        let isWin = pnl > 0;
        let actualProfit = pnl;
        
        // If market expired, determine actual outcome
        if (snapshot.timeRemainingMinutes <= 0.5) {
          if (exitOdds > 0.85) {
            isWin = true;
            actualProfit = 1 - positionEntryOdds - COMMISSION_PERCENT * 2;
          } else if (exitOdds < 0.15) {
            isWin = false;
            actualProfit = -positionEntryOdds - COMMISSION_PERCENT * 2;
          }
        }
        
        trades.push({
          marketSlug: market.marketSlug,
          direction: positionDirection,
          entryOdds: positionEntryOdds,
          exitOdds,
          pnl,
          pnlPercent,
          actualProfit,
          isWin,
          exitReason: exitSignal.reason || 'Market expired',
          entryTime: snapshots[positionEntryIndex].timeRemainingMinutes,
          exitTime: snapshot.timeRemainingMinutes,
          holdDuration: snapshots[positionEntryIndex].timeRemainingMinutes - snapshot.timeRemainingMinutes
        });
        
        // Reset position
        inPosition = false;
        positionDirection = null;
        positionEntryOdds = null;
        positionEntryIndex = null;
        
        // Create new generator to reset history for next potential trade
        generator = new SignalGenerator();
      }
    }
  }
  
  return trades;
}

/**
 * Calculate performance metrics
 */
function calculateMetrics(trades, initialBankroll) {
  if (trades.length === 0) {
    return {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      totalPnL: 0,
      avgPnL: 0,
      maxWin: 0,
      maxLoss: 0,
      maxDrawdown: 0,
      profitFactor: 0,
      finalBankroll: initialBankroll
    };
  }
  
  const wins = trades.filter(t => t.isWin).length;
  const losses = trades.length - wins;
  const winRate = (wins / trades.length) * 100;
  
  // Calculate cumulative P&L
  let bankroll = initialBankroll;
  let peakBankroll = initialBankroll;
  let maxDrawdown = 0;
  const equityCurve = [initialBankroll];
  
  let totalProfit = 0;
  let totalLoss = 0;
  
  for (const trade of trades) {
    const positionSize = bankroll * POSITION_SIZE_PERCENT;
    const tradePnL = trade.actualProfit * positionSize;
    
    bankroll += tradePnL;
    equityCurve.push(bankroll);
    
    if (tradePnL > 0) {
      totalProfit += tradePnL;
    } else {
      totalLoss += Math.abs(tradePnL);
    }
    
    if (bankroll > peakBankroll) {
      peakBankroll = bankroll;
    }
    
    const drawdown = (peakBankroll - bankroll) / peakBankroll;
    if (drawdown > maxDrawdown) {
      maxDrawdown = drawdown;
    }
  }
  
  const totalPnL = bankroll - initialBankroll;
  const avgPnL = totalPnL / trades.length;
  const profitFactor = totalLoss > 0 ? totalProfit / totalLoss : totalProfit > 0 ? Infinity : 0;
  
  // Find best and worst trades
  const sortedByPnL = [...trades].sort((a, b) => b.pnlPercent - a.pnlPercent);
  const maxWin = sortedByPnL[0]?.pnlPercent || 0;
  const maxLoss = sortedByPnL[sortedByPnL.length - 1]?.pnlPercent || 0;
  
  return {
    totalTrades: trades.length,
    wins,
    losses,
    winRate,
    totalPnL,
    avgPnL,
    maxWin,
    maxLoss,
    maxDrawdown: maxDrawdown * 100,
    profitFactor,
    finalBankroll: bankroll,
    returnPercent: ((bankroll - initialBankroll) / initialBankroll) * 100,
    equityCurve
  };
}

/**
 * Main backtest function
 */
async function runBacktest() {
  const modelName = modelVersion === 'v11' ? 'POLYBOT-MINDV11' :
                    modelVersion === 'v10' ? 'POLYBOT-MINDV10' :
                    modelVersion === 'v9' ? 'POLYBOT-MINDV9' :
                    modelVersion === 'v8' ? 'POLYBOT-MINDV8' :
                    modelVersion === 'v7' ? 'POLYBOT-MINDV7' :
                    modelVersion === 'v6' ? 'POLYBOT-MINDV6' :
                    modelVersion === 'v5' ? 'POLYBOT-MINDV5' :
                    modelVersion === 'v4' ? 'POLYBOT-MINDV4' :
                    modelVersion === 'v3' ? 'POLYBOT-MINDV3' : 
                    modelVersion === 'v2' ? 'POLYBOT-MINDV2' : 'POLYBOT-MINDV1';
  console.log(`${colors.bold}${colors.blue}╔═══════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}║         ${modelName} - Backtest Results                     ║${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  // Load data
  console.log(`${colors.cyan}Loading market data...${colors.reset}`);
  const markets = loadAllMarketData();
  
  if (markets.length === 0) {
    console.log(`${colors.red}No market data found!${colors.reset}`);
    console.log('Run the collector first: npm run collect:24h:pm2');
    return;
  }
  
  const totalSnapshots = markets.reduce((sum, m) => sum + m.snapshots.length, 0);
  console.log(`${colors.green}✓ Loaded ${markets.length} markets with ${totalSnapshots.toLocaleString()} snapshots${colors.reset}`);
  console.log('');
  
  // Run backtest
  console.log(`${colors.cyan}Running backtest...${colors.reset}`);
  
  const allTrades = [];
  const generator = new SignalGenerator();
  
  for (const market of markets) {
    const trades = backtestMarket(market, new SignalGenerator());
    allTrades.push(...trades);
  }
  
  console.log(`${colors.green}✓ Backtest complete - ${allTrades.length} trades executed${colors.reset}`);
  console.log('');
  
  // Calculate metrics
  const metrics = calculateMetrics(allTrades, INITIAL_BANKROLL);
  
  // Display results
  console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}  PERFORMANCE SUMMARY${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log('');
  
  console.log(`${colors.yellow}Trade Statistics:${colors.reset}`);
  console.log(`  Total Trades:     ${metrics.totalTrades}`);
  console.log(`  Wins:             ${metrics.wins} (${colors.green}${metrics.winRate.toFixed(1)}%${colors.reset})`);
  console.log(`  Losses:           ${metrics.losses} (${colors.red}${(100 - metrics.winRate).toFixed(1)}%${colors.reset})`);
  console.log('');
  
  console.log(`${colors.yellow}Profitability:${colors.reset}`);
  const pnlColor = metrics.totalPnL >= 0 ? colors.green : colors.red;
  const returnColor = metrics.returnPercent >= 0 ? colors.green : colors.red;
  console.log(`  Initial Bankroll: $${INITIAL_BANKROLL.toLocaleString()}`);
  console.log(`  Final Bankroll:   ${pnlColor}$${metrics.finalBankroll.toFixed(2)}${colors.reset}`);
  console.log(`  Total P&L:        ${pnlColor}$${metrics.totalPnL.toFixed(2)}${colors.reset}`);
  console.log(`  Return:           ${returnColor}${metrics.returnPercent.toFixed(2)}%${colors.reset}`);
  console.log(`  Avg P&L/Trade:    ${metrics.avgPnL >= 0 ? colors.green : colors.red}$${metrics.avgPnL.toFixed(2)}${colors.reset}`);
  console.log('');
  
  console.log(`${colors.yellow}Risk Metrics:${colors.reset}`);
  console.log(`  Max Drawdown:     ${colors.red}${metrics.maxDrawdown.toFixed(2)}%${colors.reset}`);
  console.log(`  Profit Factor:    ${metrics.profitFactor >= 1 ? colors.green : colors.red}${metrics.profitFactor.toFixed(2)}${colors.reset}`);
  console.log(`  Best Trade:       ${colors.green}+${metrics.maxWin.toFixed(2)}%${colors.reset}`);
  console.log(`  Worst Trade:      ${colors.red}${metrics.maxLoss.toFixed(2)}%${colors.reset}`);
  console.log('');
  
  // Trade breakdown by type
  console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}  TRADE BREAKDOWN${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log('');
  
  const upTrades = allTrades.filter(t => t.direction === 'UP');
  const downTrades = allTrades.filter(t => t.direction === 'DOWN');
  
  console.log(`${colors.yellow}By Direction:${colors.reset}`);
  console.log(`  UP Trades:   ${upTrades.length} (Win rate: ${upTrades.length > 0 ? (upTrades.filter(t => t.isWin).length / upTrades.length * 100).toFixed(1) : 0}%)`);
  console.log(`  DOWN Trades: ${downTrades.length} (Win rate: ${downTrades.length > 0 ? (downTrades.filter(t => t.isWin).length / downTrades.length * 100).toFixed(1) : 0}%)`);
  console.log('');
  
  // Exit reason breakdown
  const exitReasons = {};
  for (const trade of allTrades) {
    const reason = trade.exitReason || 'Unknown';
    exitReasons[reason] = (exitReasons[reason] || 0) + 1;
  }
  
  console.log(`${colors.yellow}By Exit Reason:${colors.reset}`);
  for (const [reason, count] of Object.entries(exitReasons).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${reason}: ${count}`);
  }
  console.log('');
  
  // Sample trades
  if (allTrades.length > 0) {
    console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bold}  SAMPLE TRADES${colors.reset}`);
    console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
    console.log('');
    
    const sampleTrades = allTrades.slice(0, 10);
    for (let i = 0; i < sampleTrades.length; i++) {
      const trade = sampleTrades[i];
      const dirColor = trade.direction === 'UP' ? colors.green : colors.red;
      const resultColor = trade.isWin ? colors.green : colors.red;
      
      console.log(`${colors.dim}Trade ${i + 1}:${colors.reset}`);
      console.log(`  Market: ${trade.marketSlug.substring(0, 30)}...`);
      console.log(`  Direction: ${dirColor}${trade.direction}${colors.reset}`);
      console.log(`  Entry: ${(trade.entryOdds * 100).toFixed(1)}% @ ${trade.entryTime.toFixed(1)} min`);
      console.log(`  Exit:  ${(trade.exitOdds * 100).toFixed(1)}% @ ${trade.exitTime.toFixed(1)} min`);
      console.log(`  P&L:   ${resultColor}${trade.pnlPercent >= 0 ? '+' : ''}${trade.pnlPercent.toFixed(2)}%${colors.reset} (${trade.isWin ? 'WIN' : 'LOSS'})`);
      console.log(`  Reason: ${trade.exitReason}`);
      console.log('');
    }
  }
  
  // Equity curve visualization (simple ASCII)
  if (metrics.equityCurve.length > 1) {
    console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bold}  EQUITY CURVE${colors.reset}`);
    console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
    console.log('');
    
    const curve = metrics.equityCurve;
    const min = Math.min(...curve);
    const max = Math.max(...curve);
    const range = max - min || 1;
    const height = 10;
    const width = Math.min(60, curve.length);
    
    // Sample curve to fit width
    const step = Math.max(1, Math.floor(curve.length / width));
    const sampledCurve = [];
    for (let i = 0; i < curve.length; i += step) {
      sampledCurve.push(curve[i]);
    }
    
    // Draw curve
    for (let row = height; row >= 0; row--) {
      const threshold = min + (range * row / height);
      let line = '';
      for (const value of sampledCurve) {
        if (value >= threshold) {
          line += colors.green + '█' + colors.reset;
        } else {
          line += ' ';
        }
      }
      const label = row === height ? `$${max.toFixed(0)}` : row === 0 ? `$${min.toFixed(0)}` : '';
      console.log(`  ${label.padStart(6)} │${line}`);
    }
    console.log(`         └${'─'.repeat(sampledCurve.length)}`);
    console.log(`          Start${' '.repeat(sampledCurve.length - 10)}End`);
    console.log('');
  }
  
  // Final summary
  console.log(`${colors.bold}${colors.green}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}${colors.green}  BACKTEST COMPLETE${colors.reset}`);
  console.log(`${colors.bold}${colors.green}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log('');
  
  // Model assessment
  let assessment = '';
  if (metrics.winRate >= 60 && metrics.profitFactor >= 1.5) {
    assessment = `${colors.green}STRONG${colors.reset} - Model shows promising results`;
  } else if (metrics.winRate >= 50 && metrics.profitFactor >= 1.0) {
    assessment = `${colors.yellow}MODERATE${colors.reset} - Model is marginally profitable`;
  } else {
    assessment = `${colors.red}WEAK${colors.reset} - Model needs refinement`;
  }
  
  console.log(`Model Assessment: ${assessment}`);
  console.log('');
  console.log(`${colors.cyan}Recommendations:${colors.reset}`);
  
  if (metrics.winRate < 50) {
    console.log(`  • Consider adjusting entry thresholds (currently 65%)`);
  }
  if (metrics.maxDrawdown > 20) {
    console.log(`  • Reduce position size to manage drawdown risk`);
  }
  if (metrics.profitFactor < 1.5) {
    console.log(`  • Tighten exit rules to capture more profit`);
  }
  if (allTrades.length < 20) {
    console.log(`  • Collect more data for statistically significant results`);
    console.log(`  • Current sample size (${allTrades.length} trades) is too small`);
  }
  
  console.log('');
  
  return { metrics, trades: allTrades };
}

// Run backtest
runBacktest().catch(console.error);

