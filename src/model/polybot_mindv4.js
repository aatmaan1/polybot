/**
 * POLYBOT-MINDV4 - Best of V2 + V3
 * 
 * COMBINES:
 * - V2's relaxed entry rules (more trades, 60% win rate)
 * - V3's circuit breaker (prevents catastrophic losses)
 * 
 * V2 RESULTS: 10 trades, 60% win rate, -3.11% return (one -94% loss)
 * V3 RESULTS: 2 trades, 50% win rate, +0.40% return (too selective)
 * V4 GOAL: V2's trade frequency + V3's loss protection = positive returns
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
 * Model Configuration - V4 Hybrid Parameters
 * Uses V2's entry rules with V3's exit protection
 */
const CONFIG = {
  // ============================================
  // ENTRY RULES (from V2 - more permissive)
  // ============================================
  MOMENTUM_ENTRY_THRESHOLD: 0.70,      // Enter at 70%
  MAX_ENTRY_ODDS: 0.80,                 // V2's 80% cap (more trades than V3's 75%)
  PRICE_SIGNAL_THRESHOLD: 0.002,        // 0.2% price deviation
  NEUTRAL_ODDS_RANGE: { min: 0.45, max: 0.55 },
  
  // Time filters (from V2)
  MIN_TIME_FOR_MOMENTUM_ENTRY: 6,
  MIN_TIME_FOR_PRICE_SIGNAL_ENTRY: 10,
  AVOID_ENTRY_TIME: 4,
  
  // ============================================
  // EXIT RULES (from V3 - with circuit breaker)
  // ============================================
  EXIT_TIME_THRESHOLD: 1.5,             // Exit with 1.5 min remaining
  PROFIT_TARGET: 0.90,                  // Take profit at 90%
  CIRCUIT_BREAKER: 0.25,                // V3's circuit breaker - exit if odds drop below 25%
  
  // Spread filters
  MAX_SPREAD_PERCENT: 0.025,
  
  // Risk management
  MAX_POSITION_SIZE_PERCENT: 0.05,
  MIN_CONFIDENCE_SCORE: 0.65,           // V2's threshold (more trades)
  
  // V2's simpler confirmation (no momentum count requirement)
  REQUIRE_PRICE_CONFIRMATION: true
};

/**
 * Market State Analysis
 */
class MarketAnalyzer {
  constructor() {
    this.history = [];
    this.maxHistoryLength = 50;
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
   * Calculate odds momentum
   */
  calculateOddsMomentum(lookback = 5) {
    if (this.history.length < lookback) return 0;
    
    const recent = this.history.slice(-lookback);
    const first = recent[0].oddsUp;
    const last = recent[recent.length - 1].oddsUp;
    
    return last - first;
  }
  
  /**
   * Check if odds are trending consistently
   */
  isConsistentTrend(direction, lookback = 5) {
    if (this.history.length < lookback) return false;
    
    const recent = this.history.slice(-lookback);
    let consistentMoves = 0;
    
    for (let i = 1; i < recent.length; i++) {
      const diff = recent[i].oddsUp - recent[i-1].oddsUp;
      if (direction === 'UP' && diff > 0) consistentMoves++;
      if (direction === 'DOWN' && diff < 0) consistentMoves++;
    }
    
    return consistentMoves >= lookback - 2;
  }
  
  /**
   * Check if price confirms direction
   */
  priceConfirmsDirection(direction, btcPrice, strikePrice) {
    if (!btcPrice || !strikePrice) return true;
    
    const priceVsStrike = btcPrice - strikePrice;
    
    if (direction === 'UP') {
      return priceVsStrike > 0;
    } else {
      return priceVsStrike < 0;
    }
  }
}

/**
 * Signal Generator V4 - Hybrid Model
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
   * Generate trading signal from market data
   * Uses V2's entry logic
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
    
    // Calculate derived metrics
    const priceVsStrikePercent = btcPrice && strikePrice 
      ? (btcPrice - strikePrice) / strikePrice 
      : null;
    
    const effectiveSpread = oddsUp > 0.5 
      ? (spreadUp || (bestAskUp && bestBidUp ? bestAskUp - bestBidUp : 0))
      : (spreadDown || (bestAskDown && bestBidDown ? bestAskDown - bestBidDown : 0));
    
    // ========================================
    // FILTER 1: Time Check
    // ========================================
    if (timeRemainingMinutes < this.config.AVOID_ENTRY_TIME) {
      signal.reasoning.push(`Too late: ${timeRemainingMinutes.toFixed(1)} min remaining`);
      return signal;
    }
    
    // ========================================
    // FILTER 2: Spread Check
    // ========================================
    if (effectiveSpread > this.config.MAX_SPREAD_PERCENT) {
      signal.warnings.push(`Wide spread: ${(effectiveSpread * 100).toFixed(2)}%`);
    }
    
    // ========================================
    // FILTER 3: Max Entry Odds Check
    // ========================================
    if (oddsUp > this.config.MAX_ENTRY_ODDS || oddsUp < (1 - this.config.MAX_ENTRY_ODDS)) {
      signal.reasoning.push(`Odds too extreme: ${(oddsUp * 100).toFixed(1)}%`);
      return signal;
    }
    
    // ========================================
    // RULE 1: MOMENTUM ENTRY - UP
    // ========================================
    if (oddsUp >= this.config.MOMENTUM_ENTRY_THRESHOLD && 
        oddsUp <= this.config.MAX_ENTRY_ODDS &&
        timeRemainingMinutes >= this.config.MIN_TIME_FOR_MOMENTUM_ENTRY) {
      
      // Check price confirmation if required
      const priceConfirmed = !this.config.REQUIRE_PRICE_CONFIRMATION || 
        this.analyzer.priceConfirmsDirection('UP', btcPrice, strikePrice);
      
      if (priceConfirmed) {
        signal.direction = 'UP';
        signal.confidence = 0.70;
        signal.entryPrice = bestAskUp || oddsUp;
        signal.rule = 'MOMENTUM_ENTRY_V4';
        signal.reasoning.push(`Momentum UP: odds at ${(oddsUp * 100).toFixed(1)}%`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
        
        // Boost confidence for consistent trend
        if (this.analyzer.isConsistentTrend('UP')) {
          signal.confidence += 0.1;
          signal.reasoning.push('Consistent upward trend');
        }
        
        // Boost for price confirmation
        if (priceVsStrikePercent && priceVsStrikePercent > 0) {
          signal.confidence += 0.05;
          signal.reasoning.push(`Price confirms: ${(priceVsStrikePercent * 100).toFixed(3)}% above strike`);
        }
      } else {
        signal.reasoning.push('Price does not confirm UP direction');
      }
    }
    
    // ========================================
    // RULE 2: MOMENTUM ENTRY - DOWN
    // ========================================
    else if (oddsUp <= (1 - this.config.MOMENTUM_ENTRY_THRESHOLD) && 
             oddsUp >= (1 - this.config.MAX_ENTRY_ODDS) &&
             timeRemainingMinutes >= this.config.MIN_TIME_FOR_MOMENTUM_ENTRY) {
      
      const priceConfirmed = !this.config.REQUIRE_PRICE_CONFIRMATION || 
        this.analyzer.priceConfirmsDirection('DOWN', btcPrice, strikePrice);
      
      if (priceConfirmed) {
        signal.direction = 'DOWN';
        signal.confidence = 0.70;
        signal.entryPrice = bestAskDown || (1 - oddsUp);
        signal.rule = 'MOMENTUM_ENTRY_V4';
        signal.reasoning.push(`Momentum DOWN: odds at ${((1 - oddsUp) * 100).toFixed(1)}%`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
        
        if (this.analyzer.isConsistentTrend('DOWN')) {
          signal.confidence += 0.1;
          signal.reasoning.push('Consistent downward trend');
        }
        
        if (priceVsStrikePercent && priceVsStrikePercent < 0) {
          signal.confidence += 0.05;
          signal.reasoning.push(`Price confirms: ${(Math.abs(priceVsStrikePercent) * 100).toFixed(3)}% below strike`);
        }
      } else {
        signal.reasoning.push('Price does not confirm DOWN direction');
      }
    }
    
    // ========================================
    // RULE 3: PRICE SIGNAL ENTRY (Early)
    // ========================================
    else if (!signal.direction && 
             timeRemainingMinutes >= this.config.MIN_TIME_FOR_PRICE_SIGNAL_ENTRY &&
             priceVsStrikePercent !== null &&
             oddsUp >= this.config.NEUTRAL_ODDS_RANGE.min && 
             oddsUp <= this.config.NEUTRAL_ODDS_RANGE.max) {
      
      if (priceVsStrikePercent > this.config.PRICE_SIGNAL_THRESHOLD) {
        signal.direction = 'UP';
        signal.confidence = 0.65;
        signal.entryPrice = bestAskUp || oddsUp;
        signal.rule = 'PRICE_SIGNAL_V4';
        signal.reasoning.push(`Price signal UP: ${(priceVsStrikePercent * 100).toFixed(3)}% above strike`);
        signal.reasoning.push(`Odds neutral: ${(oddsUp * 100).toFixed(1)}%`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
      }
      else if (priceVsStrikePercent < -this.config.PRICE_SIGNAL_THRESHOLD) {
        signal.direction = 'DOWN';
        signal.confidence = 0.65;
        signal.entryPrice = bestAskDown || (1 - oddsUp);
        signal.rule = 'PRICE_SIGNAL_V4';
        signal.reasoning.push(`Price signal DOWN: ${(Math.abs(priceVsStrikePercent) * 100).toFixed(3)}% below strike`);
        signal.reasoning.push(`Odds neutral: ${(oddsUp * 100).toFixed(1)}%`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
      }
    }
    
    // ========================================
    // CONFIDENCE ADJUSTMENTS
    // ========================================
    if (signal.direction) {
      if (effectiveSpread > this.config.MAX_SPREAD_PERCENT) {
        signal.confidence -= 0.1;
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
   * Uses V3's exit logic with circuit breaker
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
    
    // Exit Rule 1: Time running out
    if (timeRemainingMinutes <= this.config.EXIT_TIME_THRESHOLD) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Time exit: ${timeRemainingMinutes.toFixed(1)} min`;
      return exitSignal;
    }
    
    // Exit Rule 2: Profit target
    if (currentOdds >= this.config.PROFIT_TARGET) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Profit target: ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    // Exit Rule 3: CIRCUIT BREAKER (from V3 - prevents catastrophic losses)
    if (currentOdds <= this.config.CIRCUIT_BREAKER) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Circuit breaker: ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    return exitSignal;
  }
  
  getSummary() {
    return {
      modelName: 'polybot-mindv4',
      version: '4.0.0',
      config: this.config,
      historyLength: this.analyzer.history.length,
      description: 'V2 entry rules + V3 circuit breaker',
      features: [
        'V2 entry threshold (70%) - more trades',
        'V2 max entry odds (80%) - more opportunities',
        'V2 confidence threshold (65%) - less restrictive',
        'V3 circuit breaker (25%) - prevents catastrophic losses',
        'V3 profit target (90%) - locks in gains',
        'Time-based exit (1.5 min) - avoids expiry volatility'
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
  console.log(`${colors.bold}${colors.blue}║              POLYBOT-MINDV4 - Hybrid Model                    ║${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}║              (V2 Entries + V3 Circuit Breaker)                ║${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  const generator = new SignalGenerator();
  const summary = generator.getSummary();
  
  console.log(`${colors.cyan}Model:${colors.reset} ${summary.modelName} v${summary.version}`);
  console.log(`${colors.dim}${summary.description}${colors.reset}`);
  console.log('');
  
  console.log(`${colors.yellow}Features:${colors.reset}`);
  for (const feature of summary.features) {
    console.log(`  ✓ ${feature}`);
  }
  console.log('');
  
  console.log(`${colors.yellow}Configuration:${colors.reset}`);
  console.log(`  Entry Threshold: ${(summary.config.MOMENTUM_ENTRY_THRESHOLD * 100).toFixed(0)}%`);
  console.log(`  Max Entry Odds: ${(summary.config.MAX_ENTRY_ODDS * 100).toFixed(0)}%`);
  console.log(`  Circuit Breaker: ${(summary.config.CIRCUIT_BREAKER * 100).toFixed(0)}% (EXIT if odds drop below)`);
  console.log(`  Profit Target: ${(summary.config.PROFIT_TARGET * 100).toFixed(0)}%`);
  console.log(`  Time Exit: ${summary.config.EXIT_TIME_THRESHOLD} min`);
  console.log(`  Min Confidence: ${(summary.config.MIN_CONFIDENCE_SCORE * 100).toFixed(0)}%`);
  console.log('');
  
  console.log(`${colors.green}Expected Behavior:${colors.reset}`);
  console.log('  - More trades than V3 (V2 entry rules)');
  console.log('  - No catastrophic losses (V3 circuit breaker)');
  console.log('  - Target: 60%+ win rate with positive returns');
  console.log('');
}

