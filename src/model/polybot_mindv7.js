/**
 * POLYBOT-MINDV7 - "Smart Timing" Strategy
 * 
 * INCORPORATING KEY MARKET INSIGHTS:
 * ===================================
 * 
 * 1. CONSOLIDATION PATTERN:
 *    - Markets consolidate toward extremes (>80% or <20%) as time decreases
 *    - Once odds cross 65-70%, they RARELY reverse
 *    → STRATEGY: Enter at 65-70% and ride the consolidation to 85%+
 * 
 * 2. PRICE-ODDS CORRELATION (Strongest Predictor):
 *    - Above strike → UP odds increase
 *    - Below strike → DOWN odds increase
 *    → STRATEGY: ALWAYS require price confirmation before entry
 * 
 * 3. TIME DECAY PHASES:
 *    - Early (>10 min): Odds hover near 50% - TOO EARLY, uncertain
 *    - Mid (5-10 min): Odds start moving based on price - SWEET SPOT FOR ENTRY
 *    - Late (<5 min): Odds consolidate toward final outcome - RIDE TO EXIT
 *    → STRATEGY: Enter in MID phase (5-10 min), exit in LATE phase
 * 
 * 4. SPREAD DYNAMICS:
 *    - Spreads widen at extreme odds
 *    → STRATEGY: Enter before odds get too extreme (max 75%)
 * 
 * 5. REVERSAL RISK:
 *    - Reversals are RARE but can happen at extreme odds with little time
 *    → STRATEGY: Don't panic exit, trust the consolidation pattern
 * 
 * V7 STRATEGY: "Smart Timing"
 * ============================
 * - PHASE 1 (EARLY): Wait and observe price vs strike
 * - PHASE 2 (MID): Enter when odds cross 65% WITH price confirmation
 * - PHASE 3 (LATE): Hold position, let consolidation work
 * - EXIT: At 85% profit target OR 1 min before expiry
 */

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

/**
 * Market Phase Definitions
 */
const MARKET_PHASE = {
  EARLY: 'EARLY',      // >10 min - observe only
  MID: 'MID',          // 5-10 min - entry window
  LATE: 'LATE',        // 2-5 min - hold/ride
  EXPIRY: 'EXPIRY'     // <2 min - exit zone
};

/**
 * Model Configuration - V7 "Smart Timing" Strategy
 */
const CONFIG = {
  // ============================================
  // TIME PHASE BOUNDARIES (Based on insights)
  // ============================================
  EARLY_PHASE_MIN: 10,        // >10 min = EARLY phase
  MID_PHASE_MIN: 5,           // 5-10 min = MID phase (entry window)
  LATE_PHASE_MIN: 2,          // 2-5 min = LATE phase (hold)
  EXPIRY_PHASE_MIN: 1,        // <2 min = EXPIRY phase (exit)
  
  // ============================================
  // ENTRY RULES (Consolidation Pattern)
  // ============================================
  
  // Primary Entry: Momentum at 65-70% in MID phase
  MOMENTUM_ENTRY_MIN: 0.65,   // Enter when odds cross 65%
  MOMENTUM_ENTRY_MAX: 0.75,   // Don't enter above 75% (spreads widen)
  
  // Secondary Entry: Price signal at neutral odds in EARLY phase
  PRICE_SIGNAL_THRESHOLD: 0.002,  // 0.2% price deviation
  NEUTRAL_ODDS_MIN: 0.45,
  NEUTRAL_ODDS_MAX: 0.55,
  EARLY_ENTRY_MIN_TIME: 12,   // Need 12+ min for early entry
  
  // ============================================
  // EXIT RULES
  // ============================================
  PROFIT_TARGET: 0.85,        // Take profit at 85%
  TIME_EXIT: 1.0,             // Exit with 1 min remaining
  
  // NO circuit breaker - trust consolidation pattern
  // "Once odds cross 65-70%, they RARELY reverse"
  ENABLE_CIRCUIT_BREAKER: false,
  
  // Emergency exit only if odds drop below entry by significant amount
  EMERGENCY_EXIT_THRESHOLD: 0.20, // Only exit if odds drop 20%+ from entry
  
  // ============================================
  // CONFIRMATION REQUIREMENTS
  // ============================================
  REQUIRE_PRICE_CONFIRMATION: true,  // Always require price vs strike
  MIN_PRICE_DEVIATION: 0.001,        // 0.1% minimum price deviation
  
  // ============================================
  // SPREAD FILTER
  // ============================================
  MAX_SPREAD_PERCENT: 0.03,   // 3% max spread
  
  // ============================================
  // CONFIDENCE THRESHOLDS
  // ============================================
  MIN_CONFIDENCE_MOMENTUM: 0.75,
  MIN_CONFIDENCE_PRICE_SIGNAL: 0.70
};

/**
 * Market Phase Analyzer
 */
class PhaseAnalyzer {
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
   * Determine current market phase based on time remaining
   */
  getPhase(timeRemainingMinutes) {
    if (timeRemainingMinutes > CONFIG.EARLY_PHASE_MIN) {
      return MARKET_PHASE.EARLY;
    } else if (timeRemainingMinutes > CONFIG.MID_PHASE_MIN) {
      return MARKET_PHASE.MID;
    } else if (timeRemainingMinutes > CONFIG.EXPIRY_PHASE_MIN) {
      return MARKET_PHASE.LATE;
    } else {
      return MARKET_PHASE.EXPIRY;
    }
  }
  
  /**
   * Check if price consistently confirms direction
   */
  isPriceConfirming(direction, btcPrice, strikePrice) {
    if (!btcPrice || !strikePrice) return false;
    
    const priceVsStrike = (btcPrice - strikePrice) / strikePrice;
    
    if (direction === 'UP') {
      return priceVsStrike > CONFIG.MIN_PRICE_DEVIATION;
    } else {
      return priceVsStrike < -CONFIG.MIN_PRICE_DEVIATION;
    }
  }
  
  /**
   * Check if odds are in consolidation pattern (moving toward extreme)
   */
  isConsolidating(direction) {
    if (this.history.length < 3) return false;
    
    const recent = this.history.slice(-5);
    let movingCorrectDirection = 0;
    
    for (let i = 1; i < recent.length; i++) {
      const diff = recent[i].oddsUp - recent[i-1].oddsUp;
      
      if (direction === 'UP' && diff > 0) movingCorrectDirection++;
      if (direction === 'DOWN' && diff < 0) movingCorrectDirection++;
    }
    
    // At least 60% of recent moves should be in our direction
    return movingCorrectDirection >= (recent.length - 1) * 0.6;
  }
  
  /**
   * Get price vs strike percentage
   */
  getPriceVsStrike(btcPrice, strikePrice) {
    if (!btcPrice || !strikePrice) return null;
    return (btcPrice - strikePrice) / strikePrice;
  }
  
  /**
   * Check for reversal risk (rare but possible)
   */
  hasReversalRisk(direction, oddsUp, timeRemainingMinutes) {
    // Reversals are rare but can happen at extreme odds with little time
    // Only flag if odds are extreme AND we're in late phase
    if (timeRemainingMinutes < 3) {
      const extremeOdds = direction === 'UP' ? oddsUp > 0.85 : oddsUp < 0.15;
      if (extremeOdds) {
        return true; // Potential reversal risk - be cautious
      }
    }
    return false;
  }
}

/**
 * Signal Generator V7 - "Smart Timing" Strategy
 */
class SignalGenerator {
  constructor(config = CONFIG) {
    this.config = config;
    this.analyzer = new PhaseAnalyzer();
    this.activePosition = null;
  }
  
  updateConfig(newConfig) {
    this.config = { ...this.config, ...newConfig };
  }
  
  /**
   * Generate trading signal based on market phase and conditions
   */
  generateSignal(marketData) {
    const {
      oddsUp,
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
      rule: null,
      phase: null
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
    
    // Determine market phase
    const phase = this.analyzer.getPhase(timeRemainingMinutes);
    signal.phase = phase;
    
    // Calculate derived metrics
    const oddsDown = 1 - oddsUp;
    const priceVsStrike = this.analyzer.getPriceVsStrike(btcPrice, strikePrice);
    const effectiveSpread = oddsUp > 0.5 
      ? (spreadUp || (bestAskUp && bestBidUp ? bestAskUp - bestBidUp : 0))
      : (spreadDown || (bestAskDown && bestBidDown ? bestAskDown - bestBidDown : 0));
    
    // ========================================
    // PHASE-BASED ENTRY LOGIC
    // ========================================
    
    // EXPIRY PHASE: No new entries
    if (phase === MARKET_PHASE.EXPIRY) {
      signal.reasoning.push(`EXPIRY phase (${timeRemainingMinutes.toFixed(1)} min) - no new entries`);
      return signal;
    }
    
    // LATE PHASE: No new entries (hold existing positions)
    if (phase === MARKET_PHASE.LATE) {
      signal.reasoning.push(`LATE phase (${timeRemainingMinutes.toFixed(1)} min) - hold only`);
      return signal;
    }
    
    // ========================================
    // SPREAD FILTER
    // ========================================
    if (effectiveSpread > this.config.MAX_SPREAD_PERCENT) {
      signal.warnings.push(`Wide spread: ${(effectiveSpread * 100).toFixed(2)}%`);
    }
    
    // ========================================
    // MID PHASE: Primary Entry Window (5-10 min)
    // Enter when odds cross 65% with price confirmation
    // ========================================
    if (phase === MARKET_PHASE.MID) {
      
      // UP Entry: Odds 65-75% AND price above strike
      if (oddsUp >= this.config.MOMENTUM_ENTRY_MIN && 
          oddsUp <= this.config.MOMENTUM_ENTRY_MAX) {
        
        const priceConfirms = this.analyzer.isPriceConfirming('UP', btcPrice, strikePrice);
        const isConsolidating = this.analyzer.isConsolidating('UP');
        
        if (priceConfirms) {
          signal.direction = 'UP';
          signal.confidence = this.config.MIN_CONFIDENCE_MOMENTUM;
          signal.entryPrice = bestAskUp || oddsUp;
          signal.rule = 'CONSOLIDATION_UP';
          
          signal.reasoning.push(`MID phase entry: Odds at ${(oddsUp * 100).toFixed(1)}%`);
          signal.reasoning.push(`Price confirms UP: ${(priceVsStrike * 100).toFixed(3)}% above strike`);
          signal.reasoning.push(`Consolidation pattern: odds crossed 65%, rarely reverse`);
          signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min (entry window)`);
          
          if (isConsolidating) {
            signal.confidence += 0.1;
            signal.reasoning.push('✓ Odds consolidating in UP direction');
          }
        } else {
          signal.reasoning.push(`Odds at ${(oddsUp * 100).toFixed(1)}% but price not confirming UP`);
        }
      }
      
      // DOWN Entry: Odds 65-75% AND price below strike
      else if (oddsDown >= this.config.MOMENTUM_ENTRY_MIN && 
               oddsDown <= this.config.MOMENTUM_ENTRY_MAX) {
        
        const priceConfirms = this.analyzer.isPriceConfirming('DOWN', btcPrice, strikePrice);
        const isConsolidating = this.analyzer.isConsolidating('DOWN');
        
        if (priceConfirms) {
          signal.direction = 'DOWN';
          signal.confidence = this.config.MIN_CONFIDENCE_MOMENTUM;
          signal.entryPrice = bestAskDown || oddsDown;
          signal.rule = 'CONSOLIDATION_DOWN';
          
          signal.reasoning.push(`MID phase entry: DOWN odds at ${(oddsDown * 100).toFixed(1)}%`);
          signal.reasoning.push(`Price confirms DOWN: ${(Math.abs(priceVsStrike) * 100).toFixed(3)}% below strike`);
          signal.reasoning.push(`Consolidation pattern: odds crossed 65%, rarely reverse`);
          signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min (entry window)`);
          
          if (isConsolidating) {
            signal.confidence += 0.1;
            signal.reasoning.push('✓ Odds consolidating in DOWN direction');
          }
        } else {
          signal.reasoning.push(`DOWN odds at ${(oddsDown * 100).toFixed(1)}% but price not confirming DOWN`);
        }
      }
    }
    
    // ========================================
    // EARLY PHASE: Secondary Entry (Price Signal Only)
    // Enter at neutral odds with strong price signal
    // ========================================
    if (phase === MARKET_PHASE.EARLY && !signal.direction) {
      
      // Only if we have enough time (12+ min)
      if (timeRemainingMinutes >= this.config.EARLY_ENTRY_MIN_TIME) {
        
        // Neutral odds check
        const isNeutral = oddsUp >= this.config.NEUTRAL_ODDS_MIN && 
                          oddsUp <= this.config.NEUTRAL_ODDS_MAX;
        
        if (isNeutral && priceVsStrike !== null) {
          
          // Strong UP signal
          if (priceVsStrike > this.config.PRICE_SIGNAL_THRESHOLD) {
            signal.direction = 'UP';
            signal.confidence = this.config.MIN_CONFIDENCE_PRICE_SIGNAL;
            signal.entryPrice = bestAskUp || oddsUp;
            signal.rule = 'EARLY_PRICE_SIGNAL_UP';
            
            signal.reasoning.push(`EARLY phase price signal: ${(priceVsStrike * 100).toFixed(3)}% above strike`);
            signal.reasoning.push(`Neutral odds: ${(oddsUp * 100).toFixed(1)}% (good entry point)`);
            signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min (early entry)`);
            signal.reasoning.push(`Expect: Odds will move UP as price confirms direction`);
          }
          
          // Strong DOWN signal
          else if (priceVsStrike < -this.config.PRICE_SIGNAL_THRESHOLD) {
            signal.direction = 'DOWN';
            signal.confidence = this.config.MIN_CONFIDENCE_PRICE_SIGNAL;
            signal.entryPrice = bestAskDown || oddsDown;
            signal.rule = 'EARLY_PRICE_SIGNAL_DOWN';
            
            signal.reasoning.push(`EARLY phase price signal: ${(Math.abs(priceVsStrike) * 100).toFixed(3)}% below strike`);
            signal.reasoning.push(`Neutral odds: ${(oddsDown * 100).toFixed(1)}% (good entry point)`);
            signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min (early entry)`);
            signal.reasoning.push(`Expect: Odds will move DOWN as price confirms direction`);
          }
        }
      }
    }
    
    // ========================================
    // CONFIDENCE ADJUSTMENTS
    // ========================================
    if (signal.direction) {
      // Penalize wide spreads
      if (effectiveSpread > this.config.MAX_SPREAD_PERCENT) {
        signal.confidence -= 0.05;
        signal.warnings.push('Spread penalty applied');
      }
      
      // Check minimum confidence
      const minConfidence = signal.rule.includes('PRICE_SIGNAL') 
        ? this.config.MIN_CONFIDENCE_PRICE_SIGNAL 
        : this.config.MIN_CONFIDENCE_MOMENTUM;
      
      if (signal.confidence < minConfidence) {
        signal.warnings.push(`Confidence ${(signal.confidence * 100).toFixed(0)}% below threshold`);
        signal.direction = null;
      }
    }
    
    return signal;
  }
  
  /**
   * Check if we should exit an existing position
   * V7: Trust consolidation, minimal exits
   */
  checkExitSignal(position, marketData) {
    const { oddsUp, timeRemainingMinutes } = marketData;
    const { direction, entryOdds } = position;
    
    const exitSignal = {
      shouldExit: false,
      reason: null,
      currentPnL: null,
      phase: this.analyzer.getPhase(timeRemainingMinutes)
    };
    
    const currentOdds = direction === 'UP' ? oddsUp : (1 - oddsUp);
    exitSignal.currentPnL = (currentOdds - entryOdds) / entryOdds;
    
    // Exit Rule 1: PROFIT TARGET (85%)
    if (currentOdds >= this.config.PROFIT_TARGET) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Profit target: ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    // Exit Rule 2: TIME EXPIRY
    if (timeRemainingMinutes <= this.config.TIME_EXIT) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Time exit: ${timeRemainingMinutes.toFixed(1)} min`;
      return exitSignal;
    }
    
    // Exit Rule 3: EMERGENCY EXIT (only if massive reversal)
    // "Once odds cross 65-70%, they RARELY reverse" - so this should be rare
    const oddsDropPercent = (entryOdds - currentOdds) / entryOdds;
    if (oddsDropPercent > this.config.EMERGENCY_EXIT_THRESHOLD) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Emergency exit: ${(oddsDropPercent * 100).toFixed(1)}% drop from entry`;
      return exitSignal;
    }
    
    // NO regular circuit breaker - trust the consolidation pattern
    
    return exitSignal;
  }
  
  getSummary() {
    return {
      modelName: 'polybot-mindv7',
      version: '7.0.0',
      strategy: 'Smart Timing',
      config: this.config,
      phases: MARKET_PHASE,
      description: 'Phase-based trading using consolidation patterns and price confirmation',
      keyInsights: [
        'Consolidation: Once odds cross 65-70%, they RARELY reverse',
        'Price-Odds Correlation: BTC vs strike is strongest predictor',
        'Time Decay: Odds become extreme as expiry approaches',
        'Spread Dynamics: Enter before odds get too extreme',
        'Reversal Risk: Rare but possible - use emergency exit only'
      ],
      entryRules: [
        'MID Phase (5-10 min): Enter at 65-75% odds WITH price confirmation',
        'EARLY Phase (>12 min): Enter at neutral odds with strong price signal',
        'LATE/EXPIRY Phase: No new entries'
      ],
      exitRules: [
        'Profit target at 85%',
        'Time exit at 1 min',
        'Emergency exit only if 20%+ drop from entry'
      ]
    };
  }
}

module.exports = {
  SignalGenerator,
  PhaseAnalyzer,
  CONFIG,
  MARKET_PHASE
};

// If run directly, show model info
if (require.main === module) {
  console.log(`${colors.bold}${colors.blue}╔═══════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}║        POLYBOT-MINDV7 - "Smart Timing" Strategy               ║${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  const generator = new SignalGenerator();
  const summary = generator.getSummary();
  
  console.log(`${colors.cyan}Model:${colors.reset} ${summary.modelName} v${summary.version}`);
  console.log(`${colors.cyan}Strategy:${colors.reset} ${summary.strategy}`);
  console.log(`${colors.dim}${summary.description}${colors.reset}`);
  console.log('');
  
  console.log(`${colors.yellow}Key Market Insights (Incorporated):${colors.reset}`);
  for (const insight of summary.keyInsights) {
    console.log(`  📊 ${insight}`);
  }
  console.log('');
  
  console.log(`${colors.yellow}Market Phases:${colors.reset}`);
  console.log(`  EARLY   (>10 min): Observe, optional price signal entry`);
  console.log(`  MID     (5-10 min): ${colors.green}PRIMARY ENTRY WINDOW${colors.reset}`);
  console.log(`  LATE    (2-5 min): Hold positions, no new entries`);
  console.log(`  EXPIRY  (<2 min): Exit zone`);
  console.log('');
  
  console.log(`${colors.yellow}Entry Rules:${colors.reset}`);
  for (const rule of summary.entryRules) {
    console.log(`  ✓ ${rule}`);
  }
  console.log('');
  
  console.log(`${colors.yellow}Exit Rules:${colors.reset}`);
  for (const rule of summary.exitRules) {
    console.log(`  ✓ ${rule}`);
  }
  console.log('');
  
  console.log(`${colors.yellow}Configuration:${colors.reset}`);
  console.log(`  Momentum Entry Range: ${summary.config.MOMENTUM_ENTRY_MIN * 100}% - ${summary.config.MOMENTUM_ENTRY_MAX * 100}%`);
  console.log(`  Price Signal Threshold: ${(summary.config.PRICE_SIGNAL_THRESHOLD * 100).toFixed(2)}%`);
  console.log(`  Profit Target: ${summary.config.PROFIT_TARGET * 100}%`);
  console.log(`  Time Exit: ${summary.config.TIME_EXIT} min`);
  console.log(`  Emergency Exit: ${summary.config.EMERGENCY_EXIT_THRESHOLD * 100}% drop`);
  console.log('');
  
  console.log(`${colors.green}Expected Behavior:${colors.reset}`);
  console.log('  • Enter in MID phase when consolidation pattern starts');
  console.log('  • Trust consolidation - odds rarely reverse after 65%');
  console.log('  • Ride to 85% profit target or time expiry');
  console.log('  • Emergency exit only on massive reversals (rare)');
  console.log('');
}

