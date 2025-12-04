/**
 * PAPER TRADING SCRIPT
 * 
 * Runs the final model against live market data
 * Logs all signals and simulated trades
 * Tracks P&L without real money
 */

const { SignalGenerator } = require('../src/model/polybot_mind_final');
const fs = require('fs');
const path = require('path');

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

// Paper trading state
const state = {
  bankroll: 1000,
  initialBankroll: 1000,
  positionSize: 50,  // $50 per trade
  activePosition: null,
  trades: [],
  signals: []
};

const generator = new SignalGenerator();

/**
 * Process a market snapshot
 */
function processSnapshot(snapshot) {
  const signal = generator.generateSignal(snapshot);
  
  // Check for exit if we have position
  if (state.activePosition) {
    const exitSignal = generator.checkExitSignal(state.activePosition, snapshot);
    
    if (exitSignal.shouldExit) {
      closePosition(snapshot, exitSignal);
    }
    return;
  }
  
  // Check for entry
  if (signal.direction) {
    openPosition(signal, snapshot);
  }
}

/**
 * Open a new position
 */
function openPosition(signal, snapshot) {
  const position = {
    direction: signal.direction,
    entryOdds: signal.entryPrice,
    entryTime: snapshot.timestamp || new Date().toISOString(),
    timeRemaining: snapshot.timeRemainingMinutes,
    rule: signal.rule,
    target: signal.target,
    stopLoss: signal.stopLoss,
    size: state.positionSize,
    marketSlug: snapshot.marketSlug
  };
  
  state.activePosition = position;
  generator.setActivePosition(position);
  
  console.log(`\n${colors.green}═══ POSITION OPENED ═══${colors.reset}`);
  console.log(`${colors.cyan}Direction:${colors.reset} ${position.direction}`);
  console.log(`${colors.cyan}Entry:${colors.reset} ${(position.entryOdds * 100).toFixed(1)}%`);
  console.log(`${colors.cyan}Rule:${colors.reset} ${position.rule}`);
  console.log(`${colors.cyan}Size:${colors.reset} $${position.size}`);
  console.log(`${colors.cyan}Time:${colors.reset} ${position.timeRemaining.toFixed(1)} min remaining`);
  for (const r of signal.reasoning) {
    console.log(`  ${colors.dim}${r}${colors.reset}`);
  }
}

/**
 * Close position
 */
function closePosition(snapshot, exitSignal) {
  const position = state.activePosition;
  const currentOdds = position.direction === 'UP' ? snapshot.oddsUp : (1 - snapshot.oddsUp);
  
  const pnlPercent = (currentOdds - position.entryOdds) / position.entryOdds;
  const pnlDollar = position.size * pnlPercent;
  
  state.bankroll += pnlDollar;
  
  const trade = {
    ...position,
    exitOdds: currentOdds,
    exitTime: snapshot.timestamp || new Date().toISOString(),
    exitReason: exitSignal.reason,
    pnlPercent,
    pnlDollar,
    bankrollAfter: state.bankroll
  };
  
  state.trades.push(trade);
  state.activePosition = null;
  generator.clearActivePosition();
  
  const pnlColor = pnlDollar >= 0 ? colors.green : colors.red;
  const result = pnlDollar >= 0 ? 'WIN' : 'LOSS';
  
  console.log(`\n${pnlColor}═══ POSITION CLOSED - ${result} ═══${colors.reset}`);
  console.log(`${colors.cyan}Direction:${colors.reset} ${position.direction}`);
  console.log(`${colors.cyan}Entry:${colors.reset} ${(position.entryOdds * 100).toFixed(1)}%`);
  console.log(`${colors.cyan}Exit:${colors.reset} ${(currentOdds * 100).toFixed(1)}%`);
  console.log(`${colors.cyan}Reason:${colors.reset} ${exitSignal.reason}`);
  console.log(`${colors.cyan}P&L:${colors.reset} ${pnlColor}${pnlPercent >= 0 ? '+' : ''}${(pnlPercent * 100).toFixed(2)}% ($${pnlDollar >= 0 ? '+' : ''}${pnlDollar.toFixed(2)})${colors.reset}`);
  console.log(`${colors.cyan}Bankroll:${colors.reset} $${state.bankroll.toFixed(2)}`);
}

/**
 * Print summary
 */
function printSummary() {
  const wins = state.trades.filter(t => t.pnlDollar > 0).length;
  const losses = state.trades.filter(t => t.pnlDollar <= 0).length;
  const winRate = state.trades.length > 0 ? (wins / state.trades.length * 100).toFixed(1) : 0;
  const totalPnl = state.bankroll - state.initialBankroll;
  const returnPct = (totalPnl / state.initialBankroll * 100).toFixed(2);
  
  console.log(`\n${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}  PAPER TRADING SUMMARY${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`\n${colors.yellow}Performance:${colors.reset}`);
  console.log(`  Total Trades: ${state.trades.length}`);
  console.log(`  Wins: ${wins} | Losses: ${losses}`);
  console.log(`  Win Rate: ${winRate}%`);
  console.log(`  Initial: $${state.initialBankroll}`);
  console.log(`  Final: $${state.bankroll.toFixed(2)}`);
  console.log(`  P&L: ${totalPnl >= 0 ? colors.green : colors.red}$${totalPnl >= 0 ? '+' : ''}${totalPnl.toFixed(2)} (${returnPct}%)${colors.reset}`);
  
  if (state.trades.length > 0) {
    console.log(`\n${colors.yellow}Recent Trades:${colors.reset}`);
    const recent = state.trades.slice(-5);
    for (const t of recent) {
      const pnlColor = t.pnlDollar >= 0 ? colors.green : colors.red;
      console.log(`  ${t.direction} ${(t.entryOdds * 100).toFixed(0)}% → ${(t.exitOdds * 100).toFixed(0)}%: ${pnlColor}${t.pnlDollar >= 0 ? '+' : ''}$${t.pnlDollar.toFixed(2)}${colors.reset} (${t.rule})`);
    }
  }
  
  if (state.activePosition) {
    console.log(`\n${colors.yellow}Active Position:${colors.reset}`);
    console.log(`  ${state.activePosition.direction} @ ${(state.activePosition.entryOdds * 100).toFixed(1)}%`);
  }
  
  console.log('');
}

/**
 * Save state to file
 */
function saveState() {
  const stateFile = path.join(__dirname, '..', 'logs', 'paper_trade_state.json');
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
}

/**
 * Load state from file
 */
function loadState() {
  const stateFile = path.join(__dirname, '..', 'logs', 'paper_trade_state.json');
  if (fs.existsSync(stateFile)) {
    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf-8'));
    Object.assign(state, saved);
    console.log(`${colors.cyan}Loaded previous state: $${state.bankroll.toFixed(2)} bankroll, ${state.trades.length} trades${colors.reset}`);
  }
}

/**
 * Run paper trading on historical data (for testing)
 */
function runOnHistoricalData() {
  console.log(`${colors.bold}${colors.magenta}╔═══════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bold}${colors.magenta}║       PAPER TRADING - Historical Data Test                    ║${colors.reset}`);
  console.log(`${colors.bold}${colors.magenta}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  // Load historical data
  const dataDir = path.join(__dirname, '..', 'logs', 'market_data');
  if (!fs.existsSync(dataDir)) {
    console.log(`${colors.red}No market data found. Run data collector first.${colors.reset}`);
    return;
  }
  
  const dateDirs = fs.readdirSync(dataDir).filter(d => d.match(/^\d{4}-\d{2}-\d{2}$/)).sort();
  let totalSnapshots = 0;
  
  for (const dateDir of dateDirs) {
    const csvFiles = fs.readdirSync(path.join(dataDir, dateDir))
      .filter(f => f.endsWith('.csv') && !f.includes('orderbook'));
    
    for (const csvFile of csvFiles) {
      const filePath = path.join(dataDir, dateDir, csvFile);
      const content = fs.readFileSync(filePath, 'utf-8');
      const lines = content.trim().split('\n');
      
      if (lines.length < 2) continue;
      
      const headers = lines[0].split(',');
      
      for (let i = 1; i < lines.length; i++) {
        const values = lines[i].split(',');
        const snapshot = {};
        
        headers.forEach((header, idx) => {
          const value = values[idx];
          if (['oddsUp', 'oddsDown', 'spreadUp', 'spreadDown', 'btcPrice', 'strikePrice', 
               'bestBidUp', 'bestAskUp', 'bestBidDown', 'bestAskDown', 'timeRemainingMinutes'].includes(header)) {
            snapshot[header] = parseFloat(value) || 0;
          } else {
            snapshot[header] = value;
          }
        });
        
        if (snapshot.btcPrice && snapshot.strikePrice && snapshot.oddsUp && 
            snapshot.oddsUp > 0 && snapshot.oddsUp < 1) {
          processSnapshot(snapshot);
          totalSnapshots++;
        }
      }
    }
  }
  
  console.log(`\n${colors.cyan}Processed ${totalSnapshots} snapshots${colors.reset}`);
  printSummary();
  saveState();
}

// Run
loadState();
runOnHistoricalData();

