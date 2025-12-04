/**
 * POLYBOT-MINDV2 - Improved Trading Algorithm Model
 * 
 * IMPROVEMENTS FROM V1 BACKTEST:
 * ==============================
 * 1. REMOVED TIGHT STOP LOSS - V1's 50% stop loss caused 88% of trades to lose
 *    Binary options are volatile - need to ride through temporary reversals
 * 
 * 2. HIGHER ENTRY THRESHOLD - Increased from 65% to 70% for stronger conviction
 * 
 * 3. TIME-BASED EXITS ONLY - Exit based on time remaining, not odds reversal
 *    Markets consolidate toward final outcome - trust the direction
 * 
 * 4. AVOID ENTRIES ABOVE 80% - Too expensive, limited upside
 * 
 * 5. REQUIRE PRICE CONFIRMATION - Only enter if price supports direction
 * 
 * KEY INSIGHT FROM DATA:
 * ======================
 * In 15-min BTC markets, odds can swing wildly but tend to consolidate
 * toward the final outcome. A 70% odds position might temporarily drop
 * to 45% before recovering to 90%+. The V1 stop loss killed winning trades.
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
 * Model Configuration - V2 Tuned Parameters
 */
const CONFIG = {
  // Entry thresholds (TIGHTENED)
  MOMENTUM_ENTRY_THRESHOLD: 0.70,      // Increased from 0.65 - need stronger signal
  MAX_ENTRY_ODDS: 0.80,                 // NEW - don't enter above 80% (limited upside)
  PRICE_SIGNAL_THRESHOLD: 0.002,        // 0.2% price deviation (more sensitive)
  NEUTRAL_ODDS_RANGE: { min: 0.45, max: 0.55 }, // Tighter neutral range
  
  // Time filters (ADJUSTED)
  MIN_TIME_FOR_MOMENTUM_ENTRY: 6,       // Increased from 5 - need more time
  MIN_TIME_FOR_PRICE_SIGNAL_ENTRY: 10,  // Increased from 8 - early entry needs time
  AVOID_ENTRY_TIME: 4,                  // Increased from 3 - more buffer
  
  // Exit rules (SIMPLIFIED - time-based only)
  EXIT_TIME_THRESHOLD: 1.5,             // Exit with 1.5 min remaining
  HOLD_TO_EXPIRY: true,                 // NEW - hold position to near-expiry
  
  // NO STOP LOSS - let positions ride
  // Binary options: either win big or lose entry, stop loss just locks in losses
  
  // Spread filters
  MAX_SPREAD_PERCENT: 0.025,            // Tightened from 0.03
  
  // Risk management
  MAX_POSITION_SIZE_PERCENT: 0.05,      // Reduced from 0.10 - smaller bets
  MIN_CONFIDENCE_SCORE: 0.65,           // Increased from 0.6
  
  // Price confirmation
  REQUIRE_PRICE_CONFIRMATION: true      // NEW - price must support direction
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
   * Calculate odds momentum (rate of change over last N snapshots)
   */
  calculateOddsMomentum(lookback = 5) {
    if (this.history.length < lookback) return 0;
    
    const recent = this.history.slice(-lookback);
    const first = recent[0].oddsUp;
    const last = recent[recent.length - 1].oddsUp;
    
    return last - first;
  }
  
  /**
   * Check if odds are trending consistently in one direction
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
    
    return consistentMoves >= lookback - 2; // Allow 1 contrary move
  }
  
  /**
   * Get average odds over recent history
   */
  getAverageOdds(lookback = 5) {
    if (this.history.length < lookback) return null;
    
    const recent = this.history.slice(-lookback);
    return recent.reduce((sum, s) => sum + s.oddsUp, 0) / recent.length;
  }
  
  /**
   * Check if price confirms direction
   */
  priceConfirmsDirection(direction, btcPrice, strikePrice) {
    if (!btcPrice || !strikePrice) return true; // No data = assume confirmed
    
    const priceVsStrike = btcPrice - strikePrice;
    
    if (direction === 'UP') {
      return priceVsStrike > 0; // Price above strike confirms UP
    } else {
      return priceVsStrike < 0; // Price below strike confirms DOWN
    }
  }
}

/**
 * Signal Generator V2 - Improved Trading Logic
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
      signal.reasoning.push(`Too late to enter: ${timeRemainingMinutes.toFixed(1)} min remaining`);
      return signal;
    }
    
    // ========================================
    // FILTER 2: Spread Check
    // ========================================
    if (effectiveSpread > this.config.MAX_SPREAD_PERCENT) {
      signal.warnings.push(`Spread too wide: ${(effectiveSpread * 100).toFixed(2)}%`);
      // Continue but reduce confidence
    }
    
    // ========================================
    // FILTER 3: Max Entry Odds Check
    // ========================================
    if (oddsUp > this.config.MAX_ENTRY_ODDS || oddsUp < (1 - this.config.MAX_ENTRY_ODDS)) {
      signal.reasoning.push(`Odds too extreme for entry: ${(oddsUp * 100).toFixed(1)}%`);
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
        signal.rule = 'MOMENTUM_ENTRY_V2';
        signal.reasoning.push(`Momentum entry: UP odds at ${(oddsUp * 100).toFixed(1)}%`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
        
        // Boost confidence for consistent trend
        if (this.analyzer.isConsistentTrend('UP')) {
          signal.confidence += 0.1;
          signal.reasoning.push('Consistent upward trend detected');
        }
        
        // Boost confidence for price confirmation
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
        signal.rule = 'MOMENTUM_ENTRY_V2';
        signal.reasoning.push(`Momentum entry: DOWN odds at ${((1 - oddsUp) * 100).toFixed(1)}%`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
        
        if (this.analyzer.isConsistentTrend('DOWN')) {
          signal.confidence += 0.1;
          signal.reasoning.push('Consistent downward trend detected');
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
        signal.rule = 'PRICE_SIGNAL_V2';
        signal.reasoning.push(`Price signal: BTC ${(priceVsStrikePercent * 100).toFixed(3)}% above strike`);
        signal.reasoning.push(`Odds neutral at ${(oddsUp * 100).toFixed(1)}% - early entry`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
      }
      else if (priceVsStrikePercent < -this.config.PRICE_SIGNAL_THRESHOLD) {
        signal.direction = 'DOWN';
        signal.confidence = 0.65;
        signal.entryPrice = bestAskDown || (1 - oddsUp);
        signal.rule = 'PRICE_SIGNAL_V2';
        signal.reasoning.push(`Price signal: BTC ${(Math.abs(priceVsStrikePercent) * 100).toFixed(3)}% below strike`);
        signal.reasoning.push(`Odds neutral at ${(oddsUp * 100).toFixed(1)}% - early entry`);
        signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min remaining`);
      }
    }
    
    // ========================================
    // CONFIDENCE ADJUSTMENTS
    // ========================================
    if (signal.direction) {
      // Reduce confidence for wide spread
      if (effectiveSpread > this.config.MAX_SPREAD_PERCENT) {
        signal.confidence -= 0.1;
      }
      
      // Final confidence check
      if (signal.confidence < this.config.MIN_CONFIDENCE_SCORE) {
        signal.warnings.push(`Confidence ${(signal.confidence * 100).toFixed(0)}% below threshold`);
        signal.direction = null;
      }
    }
    
    return signal;
  }
  
  /**
   * Check if we should exit an existing position
   * V2: TIME-BASED EXITS ONLY - no stop loss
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
      exitSignal.reason = `Time exit: ${timeRemainingMinutes.toFixed(1)} min remaining`;
      return exitSignal;
    }
    
    // Exit Rule 2: Profit target (optional - take profit at 90%+)
    if (currentOdds >= 0.90) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Profit target: odds at ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    // NO STOP LOSS - let position ride
    // Binary options: temporary reversals are normal, hold for final outcome
    
    return exitSignal;
  }
  
  getSummary() {
    return {
      modelName: 'polybot-mindv2',
      version: '2.0.0',
      config: this.config,
      historyLength: this.analyzer.history.length,
      improvements: [
        'Removed tight stop loss (was causing 88% losses)',
        'Time-based exits only',
        'Higher entry threshold (70%)',
        'Price confirmation required',
        'Max entry odds cap (80%)'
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
  console.log(`${colors.bold}${colors.blue}║              POLYBOT-MINDV2 - Improved Model                  ║${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  const generator = new SignalGenerator();
  const summary = generator.getSummary();
  
  console.log(`${colors.cyan}Model:${colors.reset} ${summary.modelName} v${summary.version}`);
  console.log('');
  
  console.log(`${colors.yellow}Key Improvements from V1:${colors.reset}`);
  for (const improvement of summary.improvements) {
    console.log(`  ✓ ${improvement}`);
  }
  console.log('');
  
  console.log(`${colors.yellow}Configuration:${colors.reset}`);
  console.log(`  Momentum Entry Threshold: ${(summary.config.MOMENTUM_ENTRY_THRESHOLD * 100).toFixed(0)}%`);
  console.log(`  Max Entry Odds: ${(summary.config.MAX_ENTRY_ODDS * 100).toFixed(0)}%`);
  console.log(`  Min Time for Entry: ${summary.config.MIN_TIME_FOR_MOMENTUM_ENTRY} min`);
  console.log(`  Exit Time Threshold: ${summary.config.EXIT_TIME_THRESHOLD} min`);
  console.log(`  Stop Loss: DISABLED (time-based exits only)`);
  console.log('');
}

