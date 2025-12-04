/**
 * POLYBOT-MINDV8 - "Trust the Consolidation" Strategy
 * 
 * LEARNINGS FROM V7 FAILURE:
 * ==========================
 * V7 had 12.5% win rate, -6.46% return because:
 * - Emergency exit at 20% drop triggered 5 times
 * - These exits cut positions that would have recovered
 * - The consolidation pattern insight is correct, but we were exiting too early
 * 
 * KEY INSIGHT FROM V3/V6 SUCCESS:
 * ===============================
 * V3 and V6 were profitable with NO circuit breaker/emergency exit
 * They let positions ride to time expiry or profit target
 * 
 * V8 STRATEGY: "Trust the Consolidation"
 * ======================================
 * 1. Enter at 65-70% odds in MID phase (5-10 min) with price confirmation
 * 2. NO emergency exit - trust that odds rarely reverse after 65%
 * 3. Exit ONLY at profit target (85%) or time expiry (1 min)
 * 4. Accept occasional full losses in exchange for more winners
 * 
 * RISK/REWARD MATH:
 * - Entry at 70%, exit at 85% = +21% gain
 * - Entry at 70%, market reverses to 0% = -100% loss
 * - But reversals are RARE after 65% (per insights)
 * - Need ~18% win rate to break even (achievable)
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
  EARLY: 'EARLY',      // >10 min
  MID: 'MID',          // 5-10 min - PRIMARY entry
  LATE: 'LATE',        // 2-5 min - hold
  EXPIRY: 'EXPIRY'     // <2 min - exit
};

/**
 * Model Configuration - V8 "Trust the Consolidation"
 */
const CONFIG = {
  // ============================================
  // TIME PHASE BOUNDARIES
  // ============================================
  EARLY_PHASE_MIN: 10,
  MID_PHASE_MIN: 5,
  LATE_PHASE_MIN: 2,
  EXPIRY_PHASE_MIN: 1,
  
  // ============================================
  // ENTRY RULES - Consolidation Entry
  // ============================================
  
  // Primary: Enter at 65-72% in MID phase
  // Tighter range - don't enter too high
  MOMENTUM_ENTRY_MIN: 0.65,
  MOMENTUM_ENTRY_MAX: 0.72,   // Lower than V7 (was 75%)
  
  // Secondary: Early price signal entry
  PRICE_SIGNAL_THRESHOLD: 0.002,
  NEUTRAL_ODDS_MIN: 0.45,
  NEUTRAL_ODDS_MAX: 0.55,
  EARLY_ENTRY_MIN_TIME: 12,
  
  // ============================================
  // EXIT RULES - SIMPLE AND TRUST-BASED
  // ============================================
  PROFIT_TARGET: 0.85,
  TIME_EXIT: 1.0,
  
  // NO EMERGENCY EXIT - This is the key change
  // V7's emergency exit at 20% was cutting winners
  ENABLE_EMERGENCY_EXIT: false,
  
  // ============================================
  // CONFIRMATION
  // ============================================
  REQUIRE_PRICE_CONFIRMATION: true,
  MIN_PRICE_DEVIATION: 0.001,
  
  // ============================================
  // SPREAD FILTER
  // ============================================
  MAX_SPREAD_PERCENT: 0.025,  // Tighter spread requirement
  
  // ============================================
  // CONFIDENCE
  // ============================================
  MIN_CONFIDENCE: 0.75
};

/**
 * Phase Analyzer
 */
class PhaseAnalyzer {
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
  
  isPriceConfirming(direction, btcPrice, strikePrice) {
    if (!btcPrice || !strikePrice) return false;
    
    const priceVsStrike = (btcPrice - strikePrice) / strikePrice;
    
    if (direction === 'UP') {
      return priceVsStrike > CONFIG.MIN_PRICE_DEVIATION;
    } else {
      return priceVsStrike < -CONFIG.MIN_PRICE_DEVIATION;
    }
  }
  
  getPriceVsStrike(btcPrice, strikePrice) {
    if (!btcPrice || !strikePrice) return null;
    return (btcPrice - strikePrice) / strikePrice;
  }
  
  /**
   * Check if we're in a strong consolidation (multiple moves in same direction)
   */
  isStrongConsolidation(direction) {
    if (this.history.length < 4) return false;
    
    const recent = this.history.slice(-6);
    let consecutiveMoves = 0;
    
    for (let i = 1; i < recent.length; i++) {
      const diff = recent[i].oddsUp - recent[i-1].oddsUp;
      
      if (direction === 'UP' && diff > 0.005) consecutiveMoves++;
      else if (direction === 'DOWN' && diff < -0.005) consecutiveMoves++;
      else if (Math.abs(diff) > 0.005) consecutiveMoves = 0; // Reset on contrary move
    }
    
    return consecutiveMoves >= 2;
  }
}

/**
 * Signal Generator V8 - "Trust the Consolidation"
 */
class SignalGenerator {
  constructor(config = CONFIG) {
    this.config = config;
    this.analyzer = new PhaseAnalyzer();
  }
  
  updateConfig(newConfig) {
    this.config = { ...this.config, ...newConfig };
  }
  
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
    
    // Validate
    if (!oddsUp || oddsUp <= 0 || oddsUp >= 1) {
      signal.reasoning.push('Invalid odds data');
      return signal;
    }
    
    if (!timeRemainingMinutes || timeRemainingMinutes < 0) {
      signal.reasoning.push('Invalid time data');
      return signal;
    }
    
    const phase = this.analyzer.getPhase(timeRemainingMinutes);
    signal.phase = phase;
    
    const oddsDown = 1 - oddsUp;
    const priceVsStrike = this.analyzer.getPriceVsStrike(btcPrice, strikePrice);
    const effectiveSpread = oddsUp > 0.5 
      ? (spreadUp || (bestAskUp && bestBidUp ? bestAskUp - bestBidUp : 0))
      : (spreadDown || (bestAskDown && bestBidDown ? bestAskDown - bestBidDown : 0));
    
    // ========================================
    // NO ENTRY IN LATE/EXPIRY PHASES
    // ========================================
    if (phase === MARKET_PHASE.EXPIRY || phase === MARKET_PHASE.LATE) {
      signal.reasoning.push(`${phase} phase - no new entries`);
      return signal;
    }
    
    // ========================================
    // SPREAD FILTER - Be strict
    // ========================================
    if (effectiveSpread > this.config.MAX_SPREAD_PERCENT) {
      signal.reasoning.push(`Spread too wide: ${(effectiveSpread * 100).toFixed(2)}%`);
      return signal;
    }
    
    // ========================================
    // MID PHASE: Consolidation Entry (65-72%)
    // ========================================
    if (phase === MARKET_PHASE.MID) {
      
      // UP Entry
      if (oddsUp >= this.config.MOMENTUM_ENTRY_MIN && 
          oddsUp <= this.config.MOMENTUM_ENTRY_MAX) {
        
        const priceConfirms = this.analyzer.isPriceConfirming('UP', btcPrice, strikePrice);
        const strongConsolidation = this.analyzer.isStrongConsolidation('UP');
        
        if (priceConfirms) {
          signal.direction = 'UP';
          signal.confidence = this.config.MIN_CONFIDENCE;
          signal.entryPrice = bestAskUp || oddsUp;
          signal.rule = 'CONSOLIDATION_TRUST_UP';
          
          signal.reasoning.push(`Consolidation entry UP: ${(oddsUp * 100).toFixed(1)}%`);
          signal.reasoning.push(`Price confirms: ${(priceVsStrike * 100).toFixed(3)}% above strike`);
          signal.reasoning.push(`Phase: MID (${timeRemainingMinutes.toFixed(1)} min)`);
          signal.reasoning.push(`Strategy: Trust consolidation, no early exit`);
          
          if (strongConsolidation) {
            signal.confidence += 0.1;
            signal.reasoning.push('✓ Strong consolidation pattern');
          }
        }
      }
      
      // DOWN Entry
      else if (oddsDown >= this.config.MOMENTUM_ENTRY_MIN && 
               oddsDown <= this.config.MOMENTUM_ENTRY_MAX) {
        
        const priceConfirms = this.analyzer.isPriceConfirming('DOWN', btcPrice, strikePrice);
        const strongConsolidation = this.analyzer.isStrongConsolidation('DOWN');
        
        if (priceConfirms) {
          signal.direction = 'DOWN';
          signal.confidence = this.config.MIN_CONFIDENCE;
          signal.entryPrice = bestAskDown || oddsDown;
          signal.rule = 'CONSOLIDATION_TRUST_DOWN';
          
          signal.reasoning.push(`Consolidation entry DOWN: ${(oddsDown * 100).toFixed(1)}%`);
          signal.reasoning.push(`Price confirms: ${(Math.abs(priceVsStrike) * 100).toFixed(3)}% below strike`);
          signal.reasoning.push(`Phase: MID (${timeRemainingMinutes.toFixed(1)} min)`);
          signal.reasoning.push(`Strategy: Trust consolidation, no early exit`);
          
          if (strongConsolidation) {
            signal.confidence += 0.1;
            signal.reasoning.push('✓ Strong consolidation pattern');
          }
        }
      }
    }
    
    // ========================================
    // EARLY PHASE: Price Signal Entry (45-55%)
    // ========================================
    if (phase === MARKET_PHASE.EARLY && !signal.direction) {
      
      if (timeRemainingMinutes >= this.config.EARLY_ENTRY_MIN_TIME) {
        
        const isNeutral = oddsUp >= this.config.NEUTRAL_ODDS_MIN && 
                          oddsUp <= this.config.NEUTRAL_ODDS_MAX;
        
        if (isNeutral && priceVsStrike !== null) {
          
          // UP signal
          if (priceVsStrike > this.config.PRICE_SIGNAL_THRESHOLD) {
            signal.direction = 'UP';
            signal.confidence = 0.70;
            signal.entryPrice = bestAskUp || oddsUp;
            signal.rule = 'EARLY_PRICE_UP';
            
            signal.reasoning.push(`Early price signal UP: ${(priceVsStrike * 100).toFixed(3)}% above strike`);
            signal.reasoning.push(`Neutral odds: ${(oddsUp * 100).toFixed(1)}%`);
            signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
          }
          
          // DOWN signal
          else if (priceVsStrike < -this.config.PRICE_SIGNAL_THRESHOLD) {
            signal.direction = 'DOWN';
            signal.confidence = 0.70;
            signal.entryPrice = bestAskDown || oddsDown;
            signal.rule = 'EARLY_PRICE_DOWN';
            
            signal.reasoning.push(`Early price signal DOWN: ${(Math.abs(priceVsStrike) * 100).toFixed(3)}% below strike`);
            signal.reasoning.push(`Neutral odds: ${(oddsDown * 100).toFixed(1)}%`);
            signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
          }
        }
      }
    }
    
    return signal;
  }
  
  /**
   * Exit signal - V8: ONLY profit target or time
   * NO emergency exit - trust the consolidation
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
    exitSignal.currentPnL = (currentOdds - entryOdds) / entryOdds;
    
    // Exit 1: PROFIT TARGET
    if (currentOdds >= this.config.PROFIT_TARGET) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Profit target: ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    // Exit 2: TIME EXPIRY
    if (timeRemainingMinutes <= this.config.TIME_EXIT) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Time exit: ${timeRemainingMinutes.toFixed(1)} min`;
      return exitSignal;
    }
    
    // NO OTHER EXITS
    // Trust the consolidation pattern
    // "Once odds cross 65-70%, they RARELY reverse"
    
    return exitSignal;
  }
  
  getSummary() {
    return {
      modelName: 'polybot-mindv8',
      version: '8.0.0',
      strategy: 'Trust the Consolidation',
      config: this.config,
      description: 'Enter at 65-72% with price confirmation, NO early exit, trust consolidation',
      keyChanges: [
        'NO emergency exit (V7\'s 20% exit cut winners)',
        'Tighter entry range: 65-72% (not 65-75%)',
        'Stricter spread filter: 2.5%',
        'Only 2 exit conditions: profit target (85%) or time (1 min)'
      ],
      riskReward: {
        entryRange: '65-72%',
        profitTarget: '85%',
        expectedGain: '+18-31%',
        maxLoss: '~100% (rare - reversals after 65% are uncommon)',
        breakEvenWinRate: '~18%'
      }
    };
  }
}

module.exports = {
  SignalGenerator,
  PhaseAnalyzer,
  CONFIG,
  MARKET_PHASE
};

// If run directly
if (require.main === module) {
  console.log(`${colors.bold}${colors.blue}╔═══════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}║     POLYBOT-MINDV8 - "Trust the Consolidation" Strategy       ║${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  const generator = new SignalGenerator();
  const summary = generator.getSummary();
  
  console.log(`${colors.cyan}Model:${colors.reset} ${summary.modelName} v${summary.version}`);
  console.log(`${colors.cyan}Strategy:${colors.reset} ${summary.strategy}`);
  console.log(`${colors.dim}${summary.description}${colors.reset}`);
  console.log('');
  
  console.log(`${colors.yellow}Key Changes from V7:${colors.reset}`);
  for (const change of summary.keyChanges) {
    console.log(`  ✓ ${change}`);
  }
  console.log('');
  
  console.log(`${colors.yellow}Entry Rules:${colors.reset}`);
  console.log(`  MID Phase (5-10 min): Enter at 65-72% WITH price confirmation`);
  console.log(`  EARLY Phase (>12 min): Enter at neutral odds with price signal`);
  console.log('');
  
  console.log(`${colors.yellow}Exit Rules (SIMPLE):${colors.reset}`);
  console.log(`  1. Profit target: 85%`);
  console.log(`  2. Time exit: 1 min remaining`);
  console.log(`  ${colors.red}NO emergency exit - trust consolidation${colors.reset}`);
  console.log('');
  
  console.log(`${colors.yellow}Risk/Reward:${colors.reset}`);
  console.log(`  Entry: ${summary.riskReward.entryRange}`);
  console.log(`  Target: ${summary.riskReward.profitTarget}`);
  console.log(`  Expected Gain: ${summary.riskReward.expectedGain}`);
  console.log(`  Max Loss: ${summary.riskReward.maxLoss}`);
  console.log(`  Break-even Win Rate: ${summary.riskReward.breakEvenWinRate}`);
  console.log('');
  
  console.log(`${colors.green}Why This Should Work:${colors.reset}`);
  console.log('  • V3/V6 were profitable with NO circuit breaker');
  console.log('  • V7\'s emergency exit cut positions that would have won');
  console.log('  • "Once odds cross 65-70%, they RARELY reverse"');
  console.log('  • Simple rules = fewer ways to fail');
  console.log('');
}

