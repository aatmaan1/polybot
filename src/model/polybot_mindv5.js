/**
 * POLYBOT-MINDV5 - Optimized Model
 * 
 * IMPROVEMENTS FROM V4 BACKTEST:
 * ==============================
 * V4 had 58% win rate but -4.72% return due to large losses (-73%, -68%)
 * 
 * KEY INSIGHT: High-odds entries (77-80%) reversed badly
 *              Winners entered at lower odds (72-75%) and rode to 90%+
 * 
 * V5 CHANGES:
 * 1. RAISE CIRCUIT BREAKER: 25% → 40% (exit earlier, limit losses to ~50%)
 * 2. LOWER MAX ENTRY: 80% → 75% (avoid expensive entries that reverse)
 * 3. TIGHTER ENTRY RANGE: Only enter 70-75% (sweet spot from winning trades)
 * 4. REQUIRE TREND CONFIRMATION: Need 2+ consecutive moves in direction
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
 * Model Configuration - V5 Optimized Parameters
 */
const CONFIG = {
  // ============================================
  // ENTRY RULES (TIGHTENED based on V4 analysis)
  // ============================================
  MOMENTUM_ENTRY_THRESHOLD: 0.70,      // Enter at 70%
  MAX_ENTRY_ODDS: 0.75,                 // REDUCED from 80% - avoid expensive reversals
  PRICE_SIGNAL_THRESHOLD: 0.002,        // 0.2% price deviation
  NEUTRAL_ODDS_RANGE: { min: 0.45, max: 0.55 },
  
  // Time filters
  MIN_TIME_FOR_MOMENTUM_ENTRY: 6,
  MIN_TIME_FOR_PRICE_SIGNAL_ENTRY: 10,
  AVOID_ENTRY_TIME: 4,
  
  // ============================================
  // EXIT RULES (IMPROVED circuit breaker)
  // ============================================
  EXIT_TIME_THRESHOLD: 1.5,             // Exit with 1.5 min remaining
  PROFIT_TARGET: 0.90,                  // Take profit at 90%
  CIRCUIT_BREAKER: 0.40,                // RAISED from 25% - exit earlier, max loss ~50%
  
  // Spread filters
  MAX_SPREAD_PERCENT: 0.025,
  
  // Risk management
  MAX_POSITION_SIZE_PERCENT: 0.05,
  MIN_CONFIDENCE_SCORE: 0.65,
  
  // Trend confirmation (NEW)
  REQUIRE_TREND_CONFIRMATION: true,
  MIN_TREND_MOVES: 2,                   // Need 2 consecutive moves in direction
  
  // Price confirmation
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
   * Count consecutive moves in a direction
   */
  countConsecutiveMoves(direction) {
    if (this.history.length < 2) return 0;
    
    let count = 0;
    for (let i = this.history.length - 1; i > 0; i--) {
      const diff = this.history[i].oddsUp - this.history[i-1].oddsUp;
      
      if (direction === 'UP' && diff > 0.003) {
        count++;
      } else if (direction === 'DOWN' && diff < -0.003) {
        count++;
      } else if (Math.abs(diff) > 0.003) {
        break; // Contrary move
      }
    }
    
    return count;
  }
  
  /**
   * Check if trend is confirmed
   */
  isTrendConfirmed(direction, minMoves) {
    return this.countConsecutiveMoves(direction) >= minMoves;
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
   * Get recent volatility
   */
  getVolatility(lookback = 5) {
    if (this.history.length < lookback) return 0;
    
    const recent = this.history.slice(-lookback);
    const odds = recent.map(s => s.oddsUp);
    return Math.max(...odds) - Math.min(...odds);
  }
}

/**
 * Signal Generator V5 - Optimized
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
    // FILTER 2: Spread Check
    // ========================================
    if (effectiveSpread > this.config.MAX_SPREAD_PERCENT) {
      signal.warnings.push(`Wide spread: ${(effectiveSpread * 100).toFixed(2)}%`);
    }
    
    // ========================================
    // FILTER 3: Entry Odds Range Check (TIGHTER)
    // ========================================
    if (oddsUp > this.config.MAX_ENTRY_ODDS || oddsUp < (1 - this.config.MAX_ENTRY_ODDS)) {
      signal.reasoning.push(`Odds outside entry range: ${(oddsUp * 100).toFixed(1)}% (max: ${this.config.MAX_ENTRY_ODDS * 100}%)`);
      return signal;
    }
    
    // ========================================
    // RULE 1: MOMENTUM ENTRY - UP
    // ========================================
    if (oddsUp >= this.config.MOMENTUM_ENTRY_THRESHOLD && 
        oddsUp <= this.config.MAX_ENTRY_ODDS &&
        timeRemainingMinutes >= this.config.MIN_TIME_FOR_MOMENTUM_ENTRY) {
      
      // Check trend confirmation
      const trendConfirmed = !this.config.REQUIRE_TREND_CONFIRMATION || 
        this.analyzer.isTrendConfirmed('UP', this.config.MIN_TREND_MOVES);
      
      // Check price confirmation
      const priceConfirmed = !this.config.REQUIRE_PRICE_CONFIRMATION || 
        this.analyzer.priceConfirmsDirection('UP', btcPrice, strikePrice);
      
      if (trendConfirmed && priceConfirmed) {
        signal.direction = 'UP';
        signal.confidence = 0.70;
        signal.entryPrice = bestAskUp || oddsUp;
        signal.rule = 'MOMENTUM_ENTRY_V5';
        signal.reasoning.push(`Momentum UP: odds at ${(oddsUp * 100).toFixed(1)}%`);
        signal.reasoning.push(`Entry in sweet spot (70-75%)`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
        
        const consecutiveMoves = this.analyzer.countConsecutiveMoves('UP');
        if (consecutiveMoves >= 3) {
          signal.confidence += 0.1;
          signal.reasoning.push(`Strong trend: ${consecutiveMoves} consecutive up moves`);
        }
        
        if (priceVsStrikePercent && priceVsStrikePercent > 0) {
          signal.confidence += 0.05;
          signal.reasoning.push(`Price confirms: ${(priceVsStrikePercent * 100).toFixed(3)}% above strike`);
        }
      } else {
        if (!trendConfirmed) {
          signal.reasoning.push(`Trend not confirmed (need ${this.config.MIN_TREND_MOVES}+ moves)`);
        }
        if (!priceConfirmed) {
          signal.reasoning.push('Price does not confirm UP direction');
        }
      }
    }
    
    // ========================================
    // RULE 2: MOMENTUM ENTRY - DOWN
    // ========================================
    else if (oddsUp <= (1 - this.config.MOMENTUM_ENTRY_THRESHOLD) && 
             oddsUp >= (1 - this.config.MAX_ENTRY_ODDS) &&
             timeRemainingMinutes >= this.config.MIN_TIME_FOR_MOMENTUM_ENTRY) {
      
      const trendConfirmed = !this.config.REQUIRE_TREND_CONFIRMATION || 
        this.analyzer.isTrendConfirmed('DOWN', this.config.MIN_TREND_MOVES);
      
      const priceConfirmed = !this.config.REQUIRE_PRICE_CONFIRMATION || 
        this.analyzer.priceConfirmsDirection('DOWN', btcPrice, strikePrice);
      
      if (trendConfirmed && priceConfirmed) {
        signal.direction = 'DOWN';
        signal.confidence = 0.70;
        signal.entryPrice = bestAskDown || (1 - oddsUp);
        signal.rule = 'MOMENTUM_ENTRY_V5';
        signal.reasoning.push(`Momentum DOWN: odds at ${((1 - oddsUp) * 100).toFixed(1)}%`);
        signal.reasoning.push(`Entry in sweet spot (70-75%)`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
        
        const consecutiveMoves = this.analyzer.countConsecutiveMoves('DOWN');
        if (consecutiveMoves >= 3) {
          signal.confidence += 0.1;
          signal.reasoning.push(`Strong trend: ${consecutiveMoves} consecutive down moves`);
        }
        
        if (priceVsStrikePercent && priceVsStrikePercent < 0) {
          signal.confidence += 0.05;
          signal.reasoning.push(`Price confirms: ${(Math.abs(priceVsStrikePercent) * 100).toFixed(3)}% below strike`);
        }
      } else {
        if (!trendConfirmed) {
          signal.reasoning.push(`Trend not confirmed (need ${this.config.MIN_TREND_MOVES}+ moves)`);
        }
        if (!priceConfirmed) {
          signal.reasoning.push('Price does not confirm DOWN direction');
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
        signal.confidence = 0.65;
        signal.entryPrice = bestAskUp || oddsUp;
        signal.rule = 'PRICE_SIGNAL_V5';
        signal.reasoning.push(`Price signal UP: ${(priceVsStrikePercent * 100).toFixed(3)}% above strike`);
        signal.reasoning.push(`Odds neutral: ${(oddsUp * 100).toFixed(1)}%`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
      }
      else if (priceVsStrikePercent < -this.config.PRICE_SIGNAL_THRESHOLD) {
        signal.direction = 'DOWN';
        signal.confidence = 0.65;
        signal.entryPrice = bestAskDown || (1 - oddsUp);
        signal.rule = 'PRICE_SIGNAL_V5';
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
   * V5: Higher circuit breaker (40%) for earlier exits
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
    
    // Exit Rule 3: CIRCUIT BREAKER (40% - exit earlier than V4's 25%)
    if (currentOdds <= this.config.CIRCUIT_BREAKER) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Circuit breaker: ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    return exitSignal;
  }
  
  getSummary() {
    return {
      modelName: 'polybot-mindv5',
      version: '5.0.0',
      config: this.config,
      historyLength: this.analyzer.history.length,
      description: 'Optimized model based on V4 backtest analysis',
      changes: [
        'Circuit breaker raised: 25% → 40% (max loss ~50% vs ~75%)',
        'Max entry odds lowered: 80% → 75% (avoid expensive reversals)',
        'Entry sweet spot: 70-75% (where winners were)',
        'Trend confirmation: need 2+ consecutive moves'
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
  console.log(`${colors.bold}${colors.blue}║              POLYBOT-MINDV5 - Optimized Model                 ║${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  const generator = new SignalGenerator();
  const summary = generator.getSummary();
  
  console.log(`${colors.cyan}Model:${colors.reset} ${summary.modelName} v${summary.version}`);
  console.log(`${colors.dim}${summary.description}${colors.reset}`);
  console.log('');
  
  console.log(`${colors.yellow}V5 Changes from V4:${colors.reset}`);
  for (const change of summary.changes) {
    console.log(`  ✓ ${change}`);
  }
  console.log('');
  
  console.log(`${colors.yellow}Configuration:${colors.reset}`);
  console.log(`  Entry Range: ${(summary.config.MOMENTUM_ENTRY_THRESHOLD * 100).toFixed(0)}% - ${(summary.config.MAX_ENTRY_ODDS * 100).toFixed(0)}%`);
  console.log(`  Circuit Breaker: ${(summary.config.CIRCUIT_BREAKER * 100).toFixed(0)}% (EXIT if odds drop below)`);
  console.log(`  Profit Target: ${(summary.config.PROFIT_TARGET * 100).toFixed(0)}%`);
  console.log(`  Time Exit: ${summary.config.EXIT_TIME_THRESHOLD} min`);
  console.log(`  Min Trend Moves: ${summary.config.MIN_TREND_MOVES}`);
  console.log('');
  
  console.log(`${colors.green}Expected Improvements:${colors.reset}`);
  console.log('  - Max loss per trade: ~50% (vs V4\'s ~75%)');
  console.log('  - Avoid high-odds entries that reverse');
  console.log('  - Better risk/reward ratio');
  console.log('');
}

