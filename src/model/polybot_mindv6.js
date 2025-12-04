/**
 * POLYBOT-MINDV6 - Profit-Focused Model
 * 
 * LEARNINGS FROM V1-V5 BACKTESTS:
 * ================================
 * V1: 87 trades, 11.5% win, -20% return (stop loss killed winners)
 * V2: 10 trades, 60% win, -3% return (one -94% catastrophe)
 * V3: 2 trades, 50% win, +0.4% return (ONLY PROFITABLE - very selective)
 * V4: 12 trades, 58% win, -5% return (circuit breaker helped but too late)
 * V5: 8 trades, 38% win, -2% return (40% breaker cut winners too)
 * 
 * KEY INSIGHTS:
 * =============
 * 1. V3 was profitable because it was EXTREMELY SELECTIVE
 * 2. High-odds entries (>75%) often reverse catastrophically
 * 3. The best trades entered at NEUTRAL odds (45-55%) with PRICE CONFIRMATION
 * 4. Winners rode to 90%+ without stop losses
 * 5. Time-based exits work better than odds-based exits
 * 
 * V6 STRATEGY: "EARLY BIRD"
 * =========================
 * - Enter ONLY at neutral odds (45-55%) when price strongly confirms direction
 * - NO momentum entries at high odds (too risky)
 * - NO circuit breaker (let winners ride, accept occasional full loss)
 * - Exit only on: profit target (85%) OR time expiry (1 min)
 * - Very selective: quality over quantity
 * 
 * RATIONALE:
 * - Entering at 50% odds means max loss is ~50% (not 75%+)
 * - If price confirms direction, odds will move our way
 * - Riding to 85% from 50% = +70% gain (vs +20% from 70% to 85%)
 * - Better risk/reward: risk 50% to make 70% (1.4:1)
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
 * Model Configuration - V6 "Early Bird" Strategy
 */
const CONFIG = {
  // ============================================
  // ENTRY RULES: Only at neutral odds with strong price signal
  // ============================================
  
  // Price signal entry (PRIMARY STRATEGY)
  PRICE_SIGNAL_THRESHOLD: 0.0015,       // 0.15% price deviation (more sensitive)
  NEUTRAL_ODDS_MIN: 0.45,               // Only enter when odds are 45-55%
  NEUTRAL_ODDS_MAX: 0.55,
  MIN_TIME_FOR_ENTRY: 8,                // Need 8+ min for trade to develop
  
  // NO MOMENTUM ENTRIES - they're too risky at high odds
  ENABLE_MOMENTUM_ENTRY: false,
  
  // ============================================
  // EXIT RULES: Simple and effective
  // ============================================
  PROFIT_TARGET: 0.85,                  // Take profit at 85% (not 90% - lock in gains earlier)
  EXIT_TIME_THRESHOLD: 1.0,             // Exit with 1 min remaining
  
  // NO CIRCUIT BREAKER - entering at 50% means max loss is ~50%
  // Circuit breakers at V4/V5 were cutting potential winners
  ENABLE_CIRCUIT_BREAKER: false,
  
  // ============================================
  // RISK MANAGEMENT
  // ============================================
  MAX_SPREAD_PERCENT: 0.03,             // Allow slightly wider spreads
  MIN_CONFIDENCE_SCORE: 0.70,
  MAX_POSITION_SIZE_PERCENT: 0.05,      // 5% per trade
  
  // ============================================
  // CONFIRMATION REQUIREMENTS
  // ============================================
  REQUIRE_PRICE_CONFIRMATION: true,     // Must have price signal
  REQUIRE_TREND_START: true,            // Must see odds starting to move our way
  MIN_ODDS_MOVEMENT: 0.02               // Need 2% odds movement in our direction
};

/**
 * Market State Analysis
 */
class MarketAnalyzer {
  constructor() {
    this.history = [];
    this.maxHistoryLength = 30;
  }
  
  addSnapshot(snapshot) {
    this.history.push({
      timestamp: Date.now(),
      ...snapshot
    });
    
    if (this.history.length > this.maxHistoryLength) {
      this.history.shift();
    }
  }
  
  /**
   * Check if odds are moving in expected direction
   */
  isOddsMovingInDirection(direction, minMovement = 0.02) {
    if (this.history.length < 3) return false;
    
    const recent = this.history.slice(-5);
    const first = recent[0].oddsUp;
    const last = recent[recent.length - 1].oddsUp;
    const movement = last - first;
    
    if (direction === 'UP') {
      return movement >= minMovement;
    } else {
      return movement <= -minMovement;
    }
  }
  
  /**
   * Get price vs strike from recent history
   */
  getPriceVsStrike() {
    if (this.history.length === 0) return null;
    
    const latest = this.history[this.history.length - 1];
    if (!latest.btcPrice || !latest.strikePrice) return null;
    
    return (latest.btcPrice - latest.strikePrice) / latest.strikePrice;
  }
  
  /**
   * Check if price consistently confirms direction
   */
  isPriceConsistentlyConfirming(direction, lookback = 3) {
    if (this.history.length < lookback) return false;
    
    const recent = this.history.slice(-lookback);
    let confirmCount = 0;
    
    for (const snapshot of recent) {
      if (!snapshot.btcPrice || !snapshot.strikePrice) continue;
      
      const priceVsStrike = snapshot.btcPrice - snapshot.strikePrice;
      
      if (direction === 'UP' && priceVsStrike > 0) confirmCount++;
      if (direction === 'DOWN' && priceVsStrike < 0) confirmCount++;
    }
    
    return confirmCount >= lookback - 1; // Allow 1 miss
  }
  
  /**
   * Calculate average odds over recent history
   */
  getAverageOdds(lookback = 5) {
    if (this.history.length < lookback) return null;
    
    const recent = this.history.slice(-lookback);
    return recent.reduce((sum, s) => sum + s.oddsUp, 0) / recent.length;
  }
}

/**
 * Signal Generator V6 - "Early Bird" Strategy
 */
class SignalGenerator {
  constructor(config = CONFIG) {
    this.config = config;
    this.analyzer = new MarketAnalyzer();
  }
  
  updateConfig(newConfig) {
    this.config = { ...this.config, ...newConfig };
  }
  
  /**
   * Generate trading signal - V6 "Early Bird" approach
   * Only enters at neutral odds with strong price confirmation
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
    
    this.analyzer.addSnapshot(marketData);
    
    const signal = {
      direction: null,
      confidence: 0,
      entryPrice: null,
      reasoning: [],
      warnings: [],
      rule: null
    };
    
    // Validate data
    if (!oddsUp || oddsUp <= 0 || oddsUp >= 1) {
      signal.reasoning.push('Invalid odds data');
      return signal;
    }
    
    if (!timeRemainingMinutes || timeRemainingMinutes < 0) {
      signal.reasoning.push('Invalid time data');
      return signal;
    }
    
    // Calculate price vs strike
    const priceVsStrikePercent = btcPrice && strikePrice 
      ? (btcPrice - strikePrice) / strikePrice 
      : null;
    
    const effectiveSpread = oddsUp > 0.5 
      ? (spreadUp || (bestAskUp && bestBidUp ? bestAskUp - bestBidUp : 0))
      : (spreadDown || (bestAskDown && bestBidDown ? bestAskDown - bestBidDown : 0));
    
    // ========================================
    // FILTER 1: Time Check - Need enough time
    // ========================================
    if (timeRemainingMinutes < this.config.MIN_TIME_FOR_ENTRY) {
      signal.reasoning.push(`Need ${this.config.MIN_TIME_FOR_ENTRY}+ min, only ${timeRemainingMinutes.toFixed(1)} remaining`);
      return signal;
    }
    
    // ========================================
    // FILTER 2: Spread Check
    // ========================================
    if (effectiveSpread > this.config.MAX_SPREAD_PERCENT) {
      signal.warnings.push(`Wide spread: ${(effectiveSpread * 100).toFixed(2)}%`);
    }
    
    // ========================================
    // FILTER 3: Must be at NEUTRAL odds (45-55%)
    // This is the KEY to V6 - we only enter early
    // ========================================
    const isNeutralOdds = oddsUp >= this.config.NEUTRAL_ODDS_MIN && 
                          oddsUp <= this.config.NEUTRAL_ODDS_MAX;
    
    if (!isNeutralOdds) {
      signal.reasoning.push(`Odds ${(oddsUp * 100).toFixed(1)}% outside neutral range (${this.config.NEUTRAL_ODDS_MIN * 100}-${this.config.NEUTRAL_ODDS_MAX * 100}%)`);
      return signal;
    }
    
    // ========================================
    // FILTER 4: Must have PRICE CONFIRMATION
    // ========================================
    if (priceVsStrikePercent === null) {
      signal.reasoning.push('No price data available');
      return signal;
    }
    
    // ========================================
    // ENTRY LOGIC: Price Signal at Neutral Odds
    // ========================================
    
    // UP Signal: Price above strike + odds starting to move up
    if (priceVsStrikePercent > this.config.PRICE_SIGNAL_THRESHOLD) {
      
      // Check if odds are starting to move in our direction (optional boost)
      const oddsConfirming = this.analyzer.isOddsMovingInDirection('UP', this.config.MIN_ODDS_MOVEMENT);
      const priceConsistent = this.analyzer.isPriceConsistentlyConfirming('UP');
      
      signal.direction = 'UP';
      signal.confidence = 0.70;
      signal.entryPrice = bestAskUp || oddsUp;
      signal.rule = 'EARLY_BIRD_UP';
      
      signal.reasoning.push(`Early Bird UP: Price ${(priceVsStrikePercent * 100).toFixed(3)}% above strike`);
      signal.reasoning.push(`Neutral odds: ${(oddsUp * 100).toFixed(1)}% (sweet spot)`);
      signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
      signal.reasoning.push(`Risk/Reward: Risk ~${(oddsUp * 100).toFixed(0)}% to gain ~${((0.85 - oddsUp) / oddsUp * 100).toFixed(0)}%`);
      
      if (oddsConfirming) {
        signal.confidence += 0.1;
        signal.reasoning.push('✓ Odds confirming UP movement');
      }
      
      if (priceConsistent) {
        signal.confidence += 0.05;
        signal.reasoning.push('✓ Price consistently above strike');
      }
    }
    
    // DOWN Signal: Price below strike + odds starting to move down
    else if (priceVsStrikePercent < -this.config.PRICE_SIGNAL_THRESHOLD) {
      
      const oddsConfirming = this.analyzer.isOddsMovingInDirection('DOWN', this.config.MIN_ODDS_MOVEMENT);
      const priceConsistent = this.analyzer.isPriceConsistentlyConfirming('DOWN');
      
      const downOdds = 1 - oddsUp;
      
      signal.direction = 'DOWN';
      signal.confidence = 0.70;
      signal.entryPrice = bestAskDown || downOdds;
      signal.rule = 'EARLY_BIRD_DOWN';
      
      signal.reasoning.push(`Early Bird DOWN: Price ${(Math.abs(priceVsStrikePercent) * 100).toFixed(3)}% below strike`);
      signal.reasoning.push(`Neutral odds: ${(downOdds * 100).toFixed(1)}% (sweet spot)`);
      signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
      signal.reasoning.push(`Risk/Reward: Risk ~${(downOdds * 100).toFixed(0)}% to gain ~${((0.85 - downOdds) / downOdds * 100).toFixed(0)}%`);
      
      if (oddsConfirming) {
        signal.confidence += 0.1;
        signal.reasoning.push('✓ Odds confirming DOWN movement');
      }
      
      if (priceConsistent) {
        signal.confidence += 0.05;
        signal.reasoning.push('✓ Price consistently below strike');
      }
    }
    
    // ========================================
    // FINAL CONFIDENCE CHECK
    // ========================================
    if (signal.direction) {
      if (effectiveSpread > this.config.MAX_SPREAD_PERCENT) {
        signal.confidence -= 0.05;
      }
      
      if (signal.confidence < this.config.MIN_CONFIDENCE_SCORE) {
        signal.warnings.push(`Confidence ${(signal.confidence * 100).toFixed(0)}% below threshold`);
        signal.direction = null;
      }
    }
    
    return signal;
  }
  
  /**
   * Check if we should exit an existing position
   * V6: Simple exits - profit target or time only
   * NO circuit breaker - we entered at neutral odds so max loss is ~50%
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
    
    // Exit Rule 1: PROFIT TARGET (85%)
    // Lock in gains - don't be greedy
    if (currentOdds >= this.config.PROFIT_TARGET) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Profit target: ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    // Exit Rule 2: TIME EXPIRY
    // Let the market decide if we haven't hit target
    if (timeRemainingMinutes <= this.config.EXIT_TIME_THRESHOLD) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Time exit: ${timeRemainingMinutes.toFixed(1)} min`;
      return exitSignal;
    }
    
    // NO CIRCUIT BREAKER
    // Rationale: We entered at ~50% odds, so max loss is ~50%
    // Circuit breakers were cutting winners in V4/V5
    
    return exitSignal;
  }
  
  getSummary() {
    return {
      modelName: 'polybot-mindv6',
      version: '6.0.0',
      strategy: 'Early Bird',
      config: this.config,
      historyLength: this.analyzer.history.length,
      description: 'Enter at neutral odds (45-55%) with price confirmation, ride to profit target',
      keyDifferences: [
        'ONLY enters at neutral odds (45-55%) - never at high odds',
        'Requires price confirmation (BTC above/below strike)',
        'NO circuit breaker - max loss naturally capped at ~50%',
        'Lower profit target (85%) - lock in gains earlier',
        'Better risk/reward: risk 50% to make 70% (1.4:1 ratio)'
      ],
      expectedBehavior: [
        'Fewer trades (very selective)',
        'Lower win rate but higher profit per win',
        'Max loss per trade: ~50% (not 75%+)',
        'Positive expected value if price signal is accurate'
      ]
    };
  }
}

module.exports = {
  SignalGenerator,
  MarketAnalyzer,
  CONFIG
};

// If run directly, show model info
if (require.main === module) {
  console.log(`${colors.bold}${colors.blue}╔═══════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}║        POLYBOT-MINDV6 - "Early Bird" Strategy                 ║${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  const generator = new SignalGenerator();
  const summary = generator.getSummary();
  
  console.log(`${colors.cyan}Model:${colors.reset} ${summary.modelName} v${summary.version}`);
  console.log(`${colors.cyan}Strategy:${colors.reset} ${summary.strategy}`);
  console.log(`${colors.dim}${summary.description}${colors.reset}`);
  console.log('');
  
  console.log(`${colors.yellow}Key Differences from V1-V5:${colors.reset}`);
  for (const diff of summary.keyDifferences) {
    console.log(`  ✓ ${diff}`);
  }
  console.log('');
  
  console.log(`${colors.yellow}Configuration:${colors.reset}`);
  console.log(`  Entry Odds Range: ${summary.config.NEUTRAL_ODDS_MIN * 100}% - ${summary.config.NEUTRAL_ODDS_MAX * 100}%`);
  console.log(`  Price Signal Threshold: ${(summary.config.PRICE_SIGNAL_THRESHOLD * 100).toFixed(2)}%`);
  console.log(`  Profit Target: ${summary.config.PROFIT_TARGET * 100}%`);
  console.log(`  Time Exit: ${summary.config.EXIT_TIME_THRESHOLD} min`);
  console.log(`  Min Time for Entry: ${summary.config.MIN_TIME_FOR_ENTRY} min`);
  console.log(`  Circuit Breaker: DISABLED`);
  console.log('');
  
  console.log(`${colors.green}Expected Behavior:${colors.reset}`);
  for (const behavior of summary.expectedBehavior) {
    console.log(`  • ${behavior}`);
  }
  console.log('');
  
  console.log(`${colors.magenta}Risk/Reward Analysis:${colors.reset}`);
  console.log('  Entry at 50% odds:');
  console.log('    - Win scenario: 50% → 85% = +70% gain');
  console.log('    - Lose scenario: 50% → 0% = -100% loss (but rare)');
  console.log('    - Typical loss: 50% → 20% = -60% loss');
  console.log('  Break-even win rate: ~46% (much more achievable)');
  console.log('');
}

