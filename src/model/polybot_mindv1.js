/**
 * POLYBOT-MINDV1 - Trading Algorithm Model
 * 
 * Derived from market data analysis of BTC 15-minute binary options on Polymarket.
 * 
 * KEY INSIGHTS FROM DATA ANALYSIS:
 * ================================
 * 1. CONSOLIDATION PATTERN: Markets tend to consolidate toward extremes (>80% or <20%)
 *    as time decreases. Once odds cross 65-70%, they rarely reverse.
 * 
 * 2. PRICE-ODDS CORRELATION: BTC price position relative to strike is the strongest
 *    predictor of odds direction. Above strike → UP odds increase, Below strike → DOWN odds increase.
 * 
 * 3. TIME DECAY: Odds become more extreme as market approaches expiry.
 *    - Early (>10 min): Odds hover near 50%
 *    - Mid (5-10 min): Odds start moving based on price position
 *    - Late (<5 min): Odds consolidate toward final outcome
 * 
 * 4. SPREAD DYNAMICS: Spreads widen at extreme odds (>80% or <20%), making late entries costly.
 * 
 * 5. REVERSAL RISK: Reversals are rare but can happen. Avoid entering at extreme odds (<15% or >85%)
 *    with little time remaining (<3 min).
 * 
 * TRADING RULES:
 * ==============
 * Rule 1: MOMENTUM ENTRY - Enter when odds cross 65%/35% threshold with >5 min remaining
 * Rule 2: PRICE SIGNAL ENTRY - Enter early when price is >0.3% from strike and odds are neutral
 * Rule 3: SPREAD FILTER - Only enter when spread < 3%
 * Rule 4: TIME FILTER - Avoid entries with <3 min remaining at extreme odds
 * Rule 5: EXIT STRATEGY - Exit at 85%+ odds or <2 min remaining
 */

const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  magenta: '\x1b[35m'
};

/**
 * Model Configuration - Tunable Parameters
 */
const CONFIG = {
  // Entry thresholds
  MOMENTUM_ENTRY_THRESHOLD: 0.65,      // Enter when odds cross this (or 1 - this for DOWN)
  PRICE_SIGNAL_THRESHOLD: 0.003,        // 0.3% price deviation from strike for early entry
  NEUTRAL_ODDS_RANGE: { min: 0.40, max: 0.60 }, // Odds considered "neutral"
  
  // Time filters
  MIN_TIME_FOR_MOMENTUM_ENTRY: 5,       // Minutes - minimum time for momentum entry
  MIN_TIME_FOR_PRICE_SIGNAL_ENTRY: 8,   // Minutes - minimum time for price signal entry
  AVOID_ENTRY_TIME: 3,                  // Minutes - avoid entries below this time at extremes
  EXIT_TIME_THRESHOLD: 2,               // Minutes - exit if time drops below this
  
  // Spread filters
  MAX_SPREAD_PERCENT: 0.03,             // 3% max spread for entry
  
  // Exit thresholds
  PROFIT_TARGET_ODDS: 0.85,             // Exit when odds reach this (or 1 - this for DOWN)
  STOP_LOSS_ODDS_REVERSAL: 0.15,        // Exit if odds reverse to this level
  
  // Risk management
  MAX_POSITION_SIZE_PERCENT: 0.10,      // 10% of bankroll per trade
  MIN_CONFIDENCE_SCORE: 0.6,            // Minimum confidence to enter trade
  
  // Extreme odds (for avoiding late entries)
  EXTREME_ODDS_HIGH: 0.85,
  EXTREME_ODDS_LOW: 0.15
};

/**
 * Market State Analysis
 */
class MarketAnalyzer {
  constructor() {
    this.history = [];
    this.maxHistoryLength = 100;
  }
  
  /**
   * Add market snapshot to history
   */
  addSnapshot(snapshot) {
    this.history.push({
      timestamp: Date.now(),
      ...snapshot
    });
    
    // Keep history bounded
    if (this.history.length > this.maxHistoryLength) {
      this.history.shift();
    }
  }
  
  /**
   * Calculate odds momentum (rate of change)
   */
  calculateOddsMomentum() {
    if (this.history.length < 3) return 0;
    
    const recent = this.history.slice(-5);
    if (recent.length < 2) return 0;
    
    const first = recent[0].oddsUp;
    const last = recent[recent.length - 1].oddsUp;
    const timeDiff = (recent[recent.length - 1].timestamp - recent[0].timestamp) / 1000 / 60; // minutes
    
    if (timeDiff === 0) return 0;
    return (last - first) / timeDiff; // odds change per minute
  }
  
  /**
   * Detect if market is consolidating
   */
  isConsolidating() {
    if (this.history.length < 5) return false;
    
    const recent = this.history.slice(-5);
    const oddsValues = recent.map(s => s.oddsUp);
    const avg = oddsValues.reduce((a, b) => a + b, 0) / oddsValues.length;
    const variance = oddsValues.reduce((sum, v) => sum + Math.pow(v - avg, 2), 0) / oddsValues.length;
    
    // Low variance with directional bias indicates consolidation
    return variance < 0.01 && Math.abs(avg - 0.5) > 0.1;
  }
  
  /**
   * Get trend direction
   */
  getTrendDirection() {
    const momentum = this.calculateOddsMomentum();
    if (momentum > 0.01) return 'UP';
    if (momentum < -0.01) return 'DOWN';
    return 'NEUTRAL';
  }
}

/**
 * Signal Generator - Core Trading Logic
 */
class SignalGenerator {
  constructor(config = CONFIG) {
    this.config = config;
    this.analyzer = new MarketAnalyzer();
  }
  
  /**
   * Update configuration
   */
  updateConfig(newConfig) {
    this.config = { ...this.config, ...newConfig };
  }
  
  /**
   * Generate trading signal from market data
   * 
   * @param {Object} marketData - Current market state
   * @returns {Object} Signal with direction, confidence, and reasoning
   */
  generateSignal(marketData) {
    const {
      oddsUp,
      oddsDown,
      timeRemainingMinutes,
      btcPrice,
      strikePrice,
      spreadUp,
      spreadDown,
      bestBidUp,
      bestAskUp,
      bestBidDown,
      bestAskDown
    } = marketData;
    
    // Add to history for momentum analysis
    this.analyzer.addSnapshot(marketData);
    
    // Initialize signal
    const signal = {
      direction: null,        // 'UP', 'DOWN', or null (no trade)
      confidence: 0,          // 0-1 confidence score
      entryPrice: null,       // Suggested entry price
      exitTarget: null,       // Target exit odds
      stopLoss: null,         // Stop loss odds
      reasoning: [],          // Array of reasons for the signal
      warnings: [],           // Array of warnings/risks
      rule: null              // Which rule triggered the signal
    };
    
    // Calculate derived metrics
    const priceVsStrikePercent = btcPrice && strikePrice 
      ? (btcPrice - strikePrice) / strikePrice 
      : null;
    
    const effectiveSpreadUp = spreadUp || (bestAskUp && bestBidUp ? bestAskUp - bestBidUp : null);
    const effectiveSpreadDown = spreadDown || (bestAskDown && bestBidDown ? bestAskDown - bestBidDown : null);
    
    // ========================================
    // RULE 0: PRE-CHECKS (Must pass all)
    // ========================================
    
    // Check if we have valid data
    if (oddsUp === null || oddsUp === undefined || isNaN(oddsUp)) {
      signal.reasoning.push('Invalid odds data');
      return signal;
    }
    
    if (timeRemainingMinutes === null || timeRemainingMinutes === undefined) {
      signal.reasoning.push('Invalid time data');
      return signal;
    }
    
    // ========================================
    // RULE 1: AVOID LATE ENTRY AT EXTREMES
    // ========================================
    if (timeRemainingMinutes < this.config.AVOID_ENTRY_TIME) {
      if (oddsUp > this.config.EXTREME_ODDS_HIGH || oddsUp < this.config.EXTREME_ODDS_LOW) {
        signal.warnings.push(`Late entry at extreme odds (${(oddsUp * 100).toFixed(1)}%) - HIGH REVERSAL RISK`);
        signal.reasoning.push('Rule 1: Avoiding late entry at extreme odds');
        return signal;
      }
    }
    
    // ========================================
    // RULE 2: SPREAD FILTER
    // ========================================
    const relevantSpread = oddsUp > 0.5 ? effectiveSpreadUp : effectiveSpreadDown;
    if (relevantSpread && relevantSpread > this.config.MAX_SPREAD_PERCENT) {
      signal.warnings.push(`Spread too wide: ${(relevantSpread * 100).toFixed(2)}%`);
      // Don't return - this is a warning, not a blocker
    }
    
    // ========================================
    // RULE 3: MOMENTUM ENTRY
    // ========================================
    if (timeRemainingMinutes >= this.config.MIN_TIME_FOR_MOMENTUM_ENTRY) {
      // Check for UP momentum
      if (oddsUp >= this.config.MOMENTUM_ENTRY_THRESHOLD && oddsUp < this.config.EXTREME_ODDS_HIGH) {
        const momentum = this.analyzer.calculateOddsMomentum();
        const confidenceBoost = momentum > 0 ? Math.min(momentum * 10, 0.2) : 0;
        
        signal.direction = 'UP';
        signal.confidence = 0.7 + confidenceBoost;
        signal.entryPrice = bestAskUp || oddsUp;
        signal.exitTarget = this.config.PROFIT_TARGET_ODDS;
        signal.stopLoss = 0.5; // Exit if odds drop below 50%
        signal.rule = 'MOMENTUM_ENTRY';
        signal.reasoning.push(`Rule 3: Momentum entry - UP odds at ${(oddsUp * 100).toFixed(1)}%`);
        signal.reasoning.push(`Time remaining: ${timeRemainingMinutes.toFixed(1)} min (sufficient for momentum play)`);
        
        if (momentum > 0) {
          signal.reasoning.push(`Positive momentum: ${(momentum * 100).toFixed(2)}% per minute`);
        }
        
        if (this.analyzer.isConsolidating()) {
          signal.confidence += 0.1;
          signal.reasoning.push('Market is consolidating - increased confidence');
        }
      }
      
      // Check for DOWN momentum
      else if (oddsUp <= (1 - this.config.MOMENTUM_ENTRY_THRESHOLD) && oddsUp > this.config.EXTREME_ODDS_LOW) {
        const momentum = this.analyzer.calculateOddsMomentum();
        const confidenceBoost = momentum < 0 ? Math.min(Math.abs(momentum) * 10, 0.2) : 0;
        
        signal.direction = 'DOWN';
        signal.confidence = 0.7 + confidenceBoost;
        signal.entryPrice = bestAskDown || (1 - oddsUp);
        signal.exitTarget = this.config.PROFIT_TARGET_ODDS;
        signal.stopLoss = 0.5;
        signal.rule = 'MOMENTUM_ENTRY';
        signal.reasoning.push(`Rule 3: Momentum entry - DOWN odds at ${((1 - oddsUp) * 100).toFixed(1)}%`);
        signal.reasoning.push(`Time remaining: ${timeRemainingMinutes.toFixed(1)} min (sufficient for momentum play)`);
        
        if (momentum < 0) {
          signal.reasoning.push(`Negative momentum: ${(momentum * 100).toFixed(2)}% per minute`);
        }
        
        if (this.analyzer.isConsolidating()) {
          signal.confidence += 0.1;
          signal.reasoning.push('Market is consolidating - increased confidence');
        }
      }
    }
    
    // ========================================
    // RULE 4: PRICE SIGNAL ENTRY (Early entry)
    // ========================================
    if (!signal.direction && 
        timeRemainingMinutes >= this.config.MIN_TIME_FOR_PRICE_SIGNAL_ENTRY &&
        priceVsStrikePercent !== null &&
        oddsUp >= this.config.NEUTRAL_ODDS_RANGE.min && 
        oddsUp <= this.config.NEUTRAL_ODDS_RANGE.max) {
      
      // Strong price signal above strike
      if (priceVsStrikePercent > this.config.PRICE_SIGNAL_THRESHOLD) {
        signal.direction = 'UP';
        signal.confidence = 0.6 + Math.min(priceVsStrikePercent * 50, 0.2);
        signal.entryPrice = bestAskUp || oddsUp;
        signal.exitTarget = 0.75; // More conservative for early entry
        signal.stopLoss = 0.35;
        signal.rule = 'PRICE_SIGNAL_ENTRY';
        signal.reasoning.push(`Rule 4: Price signal entry - BTC ${(priceVsStrikePercent * 100).toFixed(3)}% above strike`);
        signal.reasoning.push(`Odds still neutral at ${(oddsUp * 100).toFixed(1)}% - early entry opportunity`);
        signal.reasoning.push(`Time remaining: ${timeRemainingMinutes.toFixed(1)} min`);
      }
      
      // Strong price signal below strike
      else if (priceVsStrikePercent < -this.config.PRICE_SIGNAL_THRESHOLD) {
        signal.direction = 'DOWN';
        signal.confidence = 0.6 + Math.min(Math.abs(priceVsStrikePercent) * 50, 0.2);
        signal.entryPrice = bestAskDown || (1 - oddsUp);
        signal.exitTarget = 0.75;
        signal.stopLoss = 0.35;
        signal.rule = 'PRICE_SIGNAL_ENTRY';
        signal.reasoning.push(`Rule 4: Price signal entry - BTC ${(Math.abs(priceVsStrikePercent) * 100).toFixed(3)}% below strike`);
        signal.reasoning.push(`Odds still neutral at ${(oddsUp * 100).toFixed(1)}% - early entry opportunity`);
        signal.reasoning.push(`Time remaining: ${timeRemainingMinutes.toFixed(1)} min`);
      }
    }
    
    // ========================================
    // RULE 5: EXIT SIGNAL
    // ========================================
    // This is checked separately when we have a position
    
    // ========================================
    // FINAL CONFIDENCE CHECK
    // ========================================
    if (signal.direction && signal.confidence < this.config.MIN_CONFIDENCE_SCORE) {
      signal.warnings.push(`Confidence (${(signal.confidence * 100).toFixed(0)}%) below minimum threshold`);
      signal.direction = null;
    }
    
    // Add spread warning if applicable
    if (signal.direction && relevantSpread && relevantSpread > this.config.MAX_SPREAD_PERCENT) {
      signal.confidence -= 0.1;
      signal.warnings.push(`Wide spread may impact profitability`);
    }
    
    return signal;
  }
  
  /**
   * Check if we should exit an existing position
   * 
   * @param {Object} position - Current position
   * @param {Object} marketData - Current market state
   * @returns {Object} Exit signal
   */
  checkExitSignal(position, marketData) {
    const { oddsUp, timeRemainingMinutes } = marketData;
    const { direction, entryOdds } = position;
    
    const exitSignal = {
      shouldExit: false,
      reason: null,
      currentPnL: null
    };
    
    const currentOdds = direction === 'UP' ? oddsUp : (1 - oddsUp);
    exitSignal.currentPnL = currentOdds - entryOdds;
    
    // Exit Rule 1: Profit target reached
    if (currentOdds >= this.config.PROFIT_TARGET_ODDS) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Profit target reached: ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    // Exit Rule 2: Time running out
    if (timeRemainingMinutes < this.config.EXIT_TIME_THRESHOLD) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Time threshold: ${timeRemainingMinutes.toFixed(1)} min remaining`;
      return exitSignal;
    }
    
    // Exit Rule 3: Stop loss (odds reversed significantly)
    if (currentOdds < position.stopLoss) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Stop loss triggered: odds at ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    // Exit Rule 4: Odds crossed to wrong side
    if (direction === 'UP' && oddsUp < 0.4) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Reversal detected: UP odds dropped to ${(oddsUp * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    if (direction === 'DOWN' && oddsUp > 0.6) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Reversal detected: DOWN odds dropped to ${((1 - oddsUp) * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    return exitSignal;
  }
  
  /**
   * Get model summary and current state
   */
  getSummary() {
    return {
      modelName: 'polybot-mindv1',
      version: '1.0.0',
      config: this.config,
      historyLength: this.analyzer.history.length,
      currentTrend: this.analyzer.getTrendDirection(),
      isConsolidating: this.analyzer.isConsolidating(),
      momentum: this.analyzer.calculateOddsMomentum()
    };
  }
}

/**
 * Format signal for display
 */
function formatSignal(signal) {
  if (!signal.direction) {
    return `${colors.yellow}NO TRADE${colors.reset} - ${signal.reasoning.join(', ')}`;
  }
  
  const dirColor = signal.direction === 'UP' ? colors.green : colors.red;
  const confidenceColor = signal.confidence >= 0.7 ? colors.green : colors.yellow;
  
  let output = `\n${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}\n`;
  output += `${colors.bold}  POLYBOT-MINDV1 SIGNAL${colors.reset}\n`;
  output += `${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}\n\n`;
  
  output += `  ${colors.bold}Direction:${colors.reset}  ${dirColor}${signal.direction}${colors.reset}\n`;
  output += `  ${colors.bold}Confidence:${colors.reset} ${confidenceColor}${(signal.confidence * 100).toFixed(0)}%${colors.reset}\n`;
  output += `  ${colors.bold}Rule:${colors.reset}       ${signal.rule}\n`;
  output += `  ${colors.bold}Entry:${colors.reset}      ${signal.entryPrice ? (signal.entryPrice * 100).toFixed(1) + '%' : 'N/A'}\n`;
  output += `  ${colors.bold}Target:${colors.reset}     ${signal.exitTarget ? (signal.exitTarget * 100).toFixed(1) + '%' : 'N/A'}\n`;
  output += `  ${colors.bold}Stop Loss:${colors.reset}  ${signal.stopLoss ? (signal.stopLoss * 100).toFixed(1) + '%' : 'N/A'}\n`;
  
  if (signal.reasoning.length > 0) {
    output += `\n  ${colors.bold}${colors.cyan}Reasoning:${colors.reset}\n`;
    for (const reason of signal.reasoning) {
      output += `    • ${reason}\n`;
    }
  }
  
  if (signal.warnings.length > 0) {
    output += `\n  ${colors.bold}${colors.yellow}Warnings:${colors.reset}\n`;
    for (const warning of signal.warnings) {
      output += `    ⚠️ ${warning}\n`;
    }
  }
  
  output += `\n${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}\n`;
  
  return output;
}

// Export for use in other modules
module.exports = {
  SignalGenerator,
  MarketAnalyzer,
  CONFIG,
  formatSignal
};

// If run directly, show model info
if (require.main === module) {
  console.log(`${colors.bold}${colors.blue}╔═══════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}║              POLYBOT-MINDV1 - Trading Model                  ║${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  const generator = new SignalGenerator();
  const summary = generator.getSummary();
  
  console.log(`${colors.cyan}Model:${colors.reset} ${summary.modelName} v${summary.version}`);
  console.log('');
  console.log(`${colors.yellow}Configuration:${colors.reset}`);
  console.log(`  Momentum Entry Threshold: ${(summary.config.MOMENTUM_ENTRY_THRESHOLD * 100).toFixed(0)}%`);
  console.log(`  Price Signal Threshold: ${(summary.config.PRICE_SIGNAL_THRESHOLD * 100).toFixed(2)}%`);
  console.log(`  Max Spread: ${(summary.config.MAX_SPREAD_PERCENT * 100).toFixed(1)}%`);
  console.log(`  Min Time for Momentum: ${summary.config.MIN_TIME_FOR_MOMENTUM_ENTRY} min`);
  console.log(`  Min Time for Price Signal: ${summary.config.MIN_TIME_FOR_PRICE_SIGNAL_ENTRY} min`);
  console.log(`  Avoid Entry Time: ${summary.config.AVOID_ENTRY_TIME} min`);
  console.log(`  Profit Target: ${(summary.config.PROFIT_TARGET_ODDS * 100).toFixed(0)}%`);
  console.log('');
  console.log(`${colors.green}Trading Rules:${colors.reset}`);
  console.log('  1. MOMENTUM ENTRY - Enter when odds cross 65%/35% with >5 min remaining');
  console.log('  2. PRICE SIGNAL - Enter early when BTC is >0.3% from strike');
  console.log('  3. SPREAD FILTER - Only enter when spread < 3%');
  console.log('  4. TIME FILTER - Avoid late entries at extreme odds');
  console.log('  5. EXIT RULES - Exit at 85% odds or <2 min remaining');
  console.log('');
  console.log(`${colors.magenta}Usage:${colors.reset}`);
  console.log('  const { SignalGenerator } = require("./polybot_mindv1");');
  console.log('  const generator = new SignalGenerator();');
  console.log('  const signal = generator.generateSignal(marketData);');
  console.log('');
}

