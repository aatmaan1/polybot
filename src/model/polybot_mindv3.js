/**
 * POLYBOT-MINDV3 - Production-Ready Trading Algorithm
 * 
 * IMPROVEMENTS FROM V2 BACKTEST:
 * ==============================
 * 1. CATASTROPHIC LOSS PROTECTION - V2 had one -94% loss that wiped gains
 *    Add a "circuit breaker" exit if odds drop below 20%
 * 
 * 2. STRICTER MAX ENTRY - Cap at 75% instead of 80%
 *    The -94% loss came from an 80% entry that completely reversed
 * 
 * 3. MOMENTUM CONFIRMATION - Require 3+ consecutive moves in direction
 * 
 * 4. VOLATILITY FILTER - Skip entry if recent volatility is too high
 * 
 * V2 RESULTS: 60% win rate, but one catastrophic loss caused -3% return
 * V3 GOAL: Maintain win rate, eliminate catastrophic losses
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
 * Model Configuration - V3 Production Parameters
 */
const CONFIG = {
  // Entry thresholds (FURTHER TIGHTENED)
  MOMENTUM_ENTRY_THRESHOLD: 0.70,      // Enter at 70%
  MAX_ENTRY_ODDS: 0.75,                 // REDUCED from 0.80 - avoid expensive entries
  PRICE_SIGNAL_THRESHOLD: 0.002,        // 0.2% price deviation
  NEUTRAL_ODDS_RANGE: { min: 0.45, max: 0.55 },
  
  // Time filters
  MIN_TIME_FOR_MOMENTUM_ENTRY: 6,
  MIN_TIME_FOR_PRICE_SIGNAL_ENTRY: 10,
  AVOID_ENTRY_TIME: 4,
  
  // Exit rules (ENHANCED)
  EXIT_TIME_THRESHOLD: 1.5,             // Exit with 1.5 min remaining
  PROFIT_TARGET: 0.90,                  // Take profit at 90%
  CIRCUIT_BREAKER: 0.25,                // NEW - Exit if odds drop below 25%
  
  // Spread filters
  MAX_SPREAD_PERCENT: 0.025,
  
  // Risk management
  MAX_POSITION_SIZE_PERCENT: 0.05,
  MIN_CONFIDENCE_SCORE: 0.70,           // Increased from 0.65
  
  // Momentum confirmation
  REQUIRE_MOMENTUM_CONFIRMATION: true,
  MIN_CONSECUTIVE_MOVES: 3,             // Need 3 moves in same direction
  
  // Volatility filter
  MAX_VOLATILITY: 0.15,                 // Skip if odds swung >15% recently
  
  // Price confirmation
  REQUIRE_PRICE_CONFIRMATION: true
};

/**
 * Market State Analysis - Enhanced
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
   * Count consecutive moves in a direction
   */
  countConsecutiveMoves(direction) {
    if (this.history.length < 2) return 0;
    
    let count = 0;
    for (let i = this.history.length - 1; i > 0; i--) {
      const diff = this.history[i].oddsUp - this.history[i-1].oddsUp;
      
      if (direction === 'UP' && diff > 0.005) {
        count++;
      } else if (direction === 'DOWN' && diff < -0.005) {
        count++;
      } else if (Math.abs(diff) > 0.005) {
        // Contrary move - stop counting
        break;
      }
      // Small moves (< 0.5%) don't count either way
    }
    
    return count;
  }
  
  /**
   * Calculate recent volatility (max swing in last N snapshots)
   */
  calculateVolatility(lookback = 10) {
    if (this.history.length < lookback) return 0;
    
    const recent = this.history.slice(-lookback);
    const odds = recent.map(s => s.oddsUp);
    const max = Math.max(...odds);
    const min = Math.min(...odds);
    
    return max - min;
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
  
  /**
   * Get trend strength (how consistently odds are moving)
   */
  getTrendStrength(lookback = 5) {
    if (this.history.length < lookback) return 0;
    
    const recent = this.history.slice(-lookback);
    let upMoves = 0;
    let downMoves = 0;
    
    for (let i = 1; i < recent.length; i++) {
      const diff = recent[i].oddsUp - recent[i-1].oddsUp;
      if (diff > 0.003) upMoves++;
      if (diff < -0.003) downMoves++;
    }
    
    const total = upMoves + downMoves;
    if (total === 0) return 0;
    
    return Math.abs(upMoves - downMoves) / total;
  }
}

/**
 * Signal Generator V3 - Production-Ready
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
    // FILTER 2: Volatility Check (NEW)
    // ========================================
    const volatility = this.analyzer.calculateVolatility();
    if (volatility > this.config.MAX_VOLATILITY) {
      signal.reasoning.push(`High volatility: ${(volatility * 100).toFixed(1)}% swing`);
      signal.warnings.push('Market too volatile for entry');
      return signal;
    }
    
    // ========================================
    // FILTER 3: Spread Check
    // ========================================
    if (effectiveSpread > this.config.MAX_SPREAD_PERCENT) {
      signal.warnings.push(`Wide spread: ${(effectiveSpread * 100).toFixed(2)}%`);
    }
    
    // ========================================
    // FILTER 4: Max Entry Odds Check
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
      
      // Check momentum confirmation
      const consecutiveMoves = this.analyzer.countConsecutiveMoves('UP');
      const momentumConfirmed = !this.config.REQUIRE_MOMENTUM_CONFIRMATION || 
        consecutiveMoves >= this.config.MIN_CONSECUTIVE_MOVES;
      
      // Check price confirmation
      const priceConfirmed = !this.config.REQUIRE_PRICE_CONFIRMATION || 
        this.analyzer.priceConfirmsDirection('UP', btcPrice, strikePrice);
      
      if (momentumConfirmed && priceConfirmed) {
        signal.direction = 'UP';
        signal.confidence = 0.70;
        signal.entryPrice = bestAskUp || oddsUp;
        signal.rule = 'MOMENTUM_ENTRY_V3';
        signal.reasoning.push(`Momentum UP: odds at ${(oddsUp * 100).toFixed(1)}%`);
        signal.reasoning.push(`${consecutiveMoves} consecutive up moves`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
        
        // Confidence boosts
        if (consecutiveMoves >= 5) {
          signal.confidence += 0.1;
          signal.reasoning.push('Strong momentum (+10% confidence)');
        }
        
        if (priceVsStrikePercent && priceVsStrikePercent > 0.002) {
          signal.confidence += 0.05;
          signal.reasoning.push(`Price confirms: ${(priceVsStrikePercent * 100).toFixed(3)}% above strike`);
        }
        
        const trendStrength = this.analyzer.getTrendStrength();
        if (trendStrength > 0.6) {
          signal.confidence += 0.05;
          signal.reasoning.push('Consistent trend pattern');
        }
      } else {
        if (!momentumConfirmed) {
          signal.reasoning.push(`Insufficient momentum: only ${consecutiveMoves} moves`);
        }
        if (!priceConfirmed) {
          signal.reasoning.push('Price does not confirm UP');
        }
      }
    }
    
    // ========================================
    // RULE 2: MOMENTUM ENTRY - DOWN
    // ========================================
    else if (oddsUp <= (1 - this.config.MOMENTUM_ENTRY_THRESHOLD) && 
             oddsUp >= (1 - this.config.MAX_ENTRY_ODDS) &&
             timeRemainingMinutes >= this.config.MIN_TIME_FOR_MOMENTUM_ENTRY) {
      
      const consecutiveMoves = this.analyzer.countConsecutiveMoves('DOWN');
      const momentumConfirmed = !this.config.REQUIRE_MOMENTUM_CONFIRMATION || 
        consecutiveMoves >= this.config.MIN_CONSECUTIVE_MOVES;
      
      const priceConfirmed = !this.config.REQUIRE_PRICE_CONFIRMATION || 
        this.analyzer.priceConfirmsDirection('DOWN', btcPrice, strikePrice);
      
      if (momentumConfirmed && priceConfirmed) {
        signal.direction = 'DOWN';
        signal.confidence = 0.70;
        signal.entryPrice = bestAskDown || (1 - oddsUp);
        signal.rule = 'MOMENTUM_ENTRY_V3';
        signal.reasoning.push(`Momentum DOWN: odds at ${((1 - oddsUp) * 100).toFixed(1)}%`);
        signal.reasoning.push(`${consecutiveMoves} consecutive down moves`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
        
        if (consecutiveMoves >= 5) {
          signal.confidence += 0.1;
          signal.reasoning.push('Strong momentum (+10% confidence)');
        }
        
        if (priceVsStrikePercent && priceVsStrikePercent < -0.002) {
          signal.confidence += 0.05;
          signal.reasoning.push(`Price confirms: ${(Math.abs(priceVsStrikePercent) * 100).toFixed(3)}% below strike`);
        }
        
        const trendStrength = this.analyzer.getTrendStrength();
        if (trendStrength > 0.6) {
          signal.confidence += 0.05;
          signal.reasoning.push('Consistent trend pattern');
        }
      } else {
        if (!momentumConfirmed) {
          signal.reasoning.push(`Insufficient momentum: only ${consecutiveMoves} moves`);
        }
        if (!priceConfirmed) {
          signal.reasoning.push('Price does not confirm DOWN');
        }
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
        signal.confidence = 0.70;
        signal.entryPrice = bestAskUp || oddsUp;
        signal.rule = 'PRICE_SIGNAL_V3';
        signal.reasoning.push(`Price signal UP: ${(priceVsStrikePercent * 100).toFixed(3)}% above strike`);
        signal.reasoning.push(`Odds neutral: ${(oddsUp * 100).toFixed(1)}%`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
      }
      else if (priceVsStrikePercent < -this.config.PRICE_SIGNAL_THRESHOLD) {
        signal.direction = 'DOWN';
        signal.confidence = 0.70;
        signal.entryPrice = bestAskDown || (1 - oddsUp);
        signal.rule = 'PRICE_SIGNAL_V3';
        signal.reasoning.push(`Price signal DOWN: ${(Math.abs(priceVsStrikePercent) * 100).toFixed(3)}% below strike`);
        signal.reasoning.push(`Odds neutral: ${(oddsUp * 100).toFixed(1)}%`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
      }
    }
    
    // ========================================
    // FINAL CONFIDENCE CHECK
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
   * V3: Time-based + Profit target + Circuit breaker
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
    
    // Exit Rule 3: Circuit breaker (NEW - prevent catastrophic losses)
    if (currentOdds <= this.config.CIRCUIT_BREAKER) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Circuit breaker: odds at ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    return exitSignal;
  }
  
  getSummary() {
    return {
      modelName: 'polybot-mindv3',
      version: '3.0.0',
      config: this.config,
      historyLength: this.analyzer.history.length,
      improvements: [
        'Circuit breaker at 25% (prevents catastrophic losses)',
        'Lower max entry odds (75%)',
        'Momentum confirmation required (3+ consecutive moves)',
        'Volatility filter (skip if >15% swing)',
        'Higher confidence threshold (70%)'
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
  console.log(`${colors.bold}${colors.blue}║              POLYBOT-MINDV3 - Production Model               ║${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  const generator = new SignalGenerator();
  const summary = generator.getSummary();
  
  console.log(`${colors.cyan}Model:${colors.reset} ${summary.modelName} v${summary.version}`);
  console.log('');
  
  console.log(`${colors.yellow}Key Improvements:${colors.reset}`);
  for (const improvement of summary.improvements) {
    console.log(`  ✓ ${improvement}`);
  }
  console.log('');
  
  console.log(`${colors.yellow}Configuration:${colors.reset}`);
  console.log(`  Entry Threshold: ${(summary.config.MOMENTUM_ENTRY_THRESHOLD * 100).toFixed(0)}%`);
  console.log(`  Max Entry Odds: ${(summary.config.MAX_ENTRY_ODDS * 100).toFixed(0)}%`);
  console.log(`  Circuit Breaker: ${(summary.config.CIRCUIT_BREAKER * 100).toFixed(0)}%`);
  console.log(`  Profit Target: ${(summary.config.PROFIT_TARGET * 100).toFixed(0)}%`);
  console.log(`  Min Consecutive Moves: ${summary.config.MIN_CONSECUTIVE_MOVES}`);
  console.log(`  Max Volatility: ${(summary.config.MAX_VOLATILITY * 100).toFixed(0)}%`);
  console.log('');
}

