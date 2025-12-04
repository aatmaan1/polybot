/**
 * POLYBOT-MINDV11 - "Adaptive Edge" Strategy
 * 
 * DESIGN PHILOSOPHY:
 * ==================
 * - Flexible, adaptive rules (not rigid thresholds)
 * - Calculate risk/reward dynamically based on current conditions
 * - Two complementary strategies that work together
 * - Target market resolution (100%) to maximize gains
 * 
 * CORE PRINCIPLES:
 * 1. Only trade when risk/reward is favorable (>1:1)
 * 2. Price deviation is the primary edge indicator
 * 3. Time remaining affects confidence and stop placement
 * 4. Stop loss gives room to breathe but limits catastrophic losses
 * 5. Let winners ride to 100% (market resolution)
 * 
 * STRATEGIES:
 * 1. Early Bird: Enter early at neutral odds with price signal
 * 2. Momentum Sniper: Enter when momentum is building with price confirmation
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
 * Model Configuration - V11 "Adaptive Edge"
 * These are GUIDELINES, not hard rules
 */
const CONFIG = {
  // ============================================
  // STRATEGY 1: EARLY BIRD
  // Enter early at neutral odds with price confirmation
  // ============================================
  EARLY_BIRD: {
    ENABLED: true,
    // Flexible neutral range (around 50%)
    NEUTRAL_ODDS_CENTER: 0.50,
    NEUTRAL_ODDS_RANGE: 0.08,          // ±8% = 42-58%
    // Price signal (percentage of strike)
    MIN_PRICE_SIGNAL_PERCENT: 0.001,   // 0.1% minimum
    PREFERRED_PRICE_SIGNAL: 0.002,     // 0.2% preferred
    // Time requirements
    MIN_TIME: 10,                       // At least 10 min
    // No stop loss - rely on time exit
    USE_STOP_LOSS: false,
    // Target market resolution
    TARGET: 1.00
  },
  
  // ============================================
  // STRATEGY 2: MOMENTUM SNIPER
  // Enter when momentum is confirmed by price
  // ============================================
  MOMENTUM_SNIPER: {
    ENABLED: true,
    // Entry range (flexible based on conditions)
    PREFERRED_ENTRY_MIN: 0.65,         // Prefer 65%+
    PREFERRED_ENTRY_MAX: 0.85,         // Prefer under 85%
    // Price deviation (in dollars) - flexible
    MIN_PRICE_DEVIATION: 75,           // $75 minimum
    PREFERRED_PRICE_DEVIATION: 150,    // $150 preferred
    // Time window
    MIN_TIME: 3,                        // At least 3 min
    MAX_TIME: 12,                       // Not too early
    // Stop loss - adaptive based on entry
    USE_STOP_LOSS: true,
    STOP_LOSS_OFFSET: 0.15,            // Stop 15% below entry (e.g., 75% entry → 60% stop)
    MIN_STOP_LOSS: 0.40,               // Never stop below 40%
    // Target market resolution
    TARGET: 1.00
  },
  
  // ============================================
  // RISK/REWARD REQUIREMENTS
  // ============================================
  MIN_RISK_REWARD_RATIO: 1.0,          // At least 1:1
  PREFERRED_RISK_REWARD: 1.5,          // Prefer 1.5:1 or better
  
  // ============================================
  // GLOBAL SETTINGS
  // ============================================
  TIME_EXIT: 1.0,                       // Exit with 1 min remaining
  MAX_SPREAD_PERCENT: 0.03,             // 3% max spread (flexible)
};

/**
 * Calculate dynamic stop loss based on entry odds
 */
function calculateStopLoss(entryOdds, config) {
  if (!config.USE_STOP_LOSS) return null;
  
  // Stop loss is entry minus offset, but never below minimum
  const stopLoss = Math.max(
    entryOdds - config.STOP_LOSS_OFFSET,
    config.MIN_STOP_LOSS
  );
  
  return stopLoss;
}

/**
 * Calculate risk/reward ratio
 */
function calculateRiskReward(entryOdds, targetOdds, stopLoss) {
  if (!stopLoss) return Infinity; // No stop = infinite R:R (but also infinite risk)
  
  const potentialGain = (targetOdds - entryOdds) / entryOdds;
  const potentialLoss = (entryOdds - stopLoss) / entryOdds;
  
  if (potentialLoss <= 0) return Infinity;
  
  return potentialGain / potentialLoss;
}

/**
 * Estimate confidence based on conditions
 */
function estimateConfidence(priceDeviation, timeRemaining, oddsConfirming, config) {
  let confidence = 0.50; // Base confidence
  
  // Price deviation boost
  if (Math.abs(priceDeviation) >= config.PREFERRED_PRICE_DEVIATION) {
    confidence += 0.20;
  } else if (Math.abs(priceDeviation) >= config.MIN_PRICE_DEVIATION) {
    confidence += 0.10;
  }
  
  // Time boost (more time = more confidence for early, less for sniper)
  if (timeRemaining >= 8) {
    confidence += 0.05;
  }
  
  // Odds confirmation boost
  if (oddsConfirming) {
    confidence += 0.10;
  }
  
  return Math.min(confidence, 0.95); // Cap at 95%
}

/**
 * Market Analyzer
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
  
  getPriceDeviation(btcPrice, strikePrice) {
    if (!btcPrice || !strikePrice) return null;
    return btcPrice - strikePrice;
  }
  
  getPriceDeviationPercent(btcPrice, strikePrice) {
    if (!btcPrice || !strikePrice) return null;
    return (btcPrice - strikePrice) / strikePrice;
  }
  
  /**
   * Check if odds are trending in direction
   */
  isOddsTrending(direction, minMoves = 2) {
    if (this.history.length < 3) return false;
    
    const recent = this.history.slice(-5);
    let trendingMoves = 0;
    
    for (let i = 1; i < recent.length; i++) {
      const diff = recent[i].oddsUp - recent[i-1].oddsUp;
      if (direction === 'UP' && diff > 0.01) trendingMoves++;
      if (direction === 'DOWN' && diff < -0.01) trendingMoves++;
    }
    
    return trendingMoves >= minMoves;
  }
  
  /**
   * Check if price is consistently on one side
   */
  isPriceConsistent(direction, lookback = 3) {
    if (this.history.length < lookback) return true; // Assume consistent if not enough data
    
    const recent = this.history.slice(-lookback);
    let consistent = 0;
    
    for (const snap of recent) {
      if (!snap.btcPrice || !snap.strikePrice) continue;
      const dev = snap.btcPrice - snap.strikePrice;
      if (direction === 'UP' && dev > 0) consistent++;
      if (direction === 'DOWN' && dev < 0) consistent++;
    }
    
    return consistent >= lookback - 1;
  }
}

/**
 * Signal Generator V11 - "Adaptive Edge"
 */
class SignalGenerator {
  constructor(config = CONFIG) {
    this.config = config;
    this.analyzer = new MarketAnalyzer();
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
      stopLoss: null,
      profitTarget: null,
      riskReward: null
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
    
    const oddsDown = 1 - oddsUp;
    const priceDeviation = this.analyzer.getPriceDeviation(btcPrice, strikePrice);
    const priceDeviationPercent = this.analyzer.getPriceDeviationPercent(btcPrice, strikePrice);
    const absDeviation = priceDeviation ? Math.abs(priceDeviation) : 0;
    
    const effectiveSpread = oddsUp > 0.5 
      ? (spreadUp || (bestAskUp && bestBidUp ? bestAskUp - bestBidUp : 0))
      : (spreadDown || (bestAskDown && bestBidDown ? bestAskDown - bestBidDown : 0));
    
    // ========================================
    // SPREAD CHECK (soft limit)
    // ========================================
    if (effectiveSpread > this.config.MAX_SPREAD_PERCENT) {
      signal.warnings.push(`Wide spread: ${(effectiveSpread * 100).toFixed(2)}%`);
      // Don't return - just warn
    }
    
    // ========================================
    // STRATEGY 1: MOMENTUM SNIPER
    // Enter when momentum is confirmed by price
    // ========================================
    const sniper = this.config.MOMENTUM_SNIPER;
    if (sniper.ENABLED && priceDeviation !== null) {
      
      const inTimeWindow = timeRemainingMinutes >= sniper.MIN_TIME && 
                           timeRemainingMinutes <= sniper.MAX_TIME;
      const hasDeviation = absDeviation >= sniper.MIN_PRICE_DEVIATION;
      
      // UP Sniper
      if (inTimeWindow && hasDeviation && priceDeviation > 0) {
        const inEntryRange = oddsUp >= sniper.PREFERRED_ENTRY_MIN && 
                            oddsUp <= sniper.PREFERRED_ENTRY_MAX;
        
        if (inEntryRange) {
          const stopLoss = calculateStopLoss(oddsUp, sniper);
          const riskReward = calculateRiskReward(oddsUp, sniper.TARGET, stopLoss);
          const isTrending = this.analyzer.isOddsTrending('UP');
          const isPriceConsistent = this.analyzer.isPriceConsistent('UP');
          
          // Check risk/reward
          if (riskReward >= this.config.MIN_RISK_REWARD_RATIO) {
            const confidence = estimateConfidence(priceDeviation, timeRemainingMinutes, isTrending, sniper);
            
            signal.direction = 'UP';
            signal.confidence = confidence;
            signal.entryPrice = bestAskUp || oddsUp;
            signal.rule = 'MOMENTUM_SNIPER_UP';
            signal.stopLoss = stopLoss;
            signal.profitTarget = sniper.TARGET;
            signal.riskReward = riskReward;
            
            signal.reasoning.push(`🎯 MOMENTUM SNIPER UP`);
            signal.reasoning.push(`Price: $${absDeviation.toFixed(0)} above strike`);
            signal.reasoning.push(`Entry: ${(oddsUp * 100).toFixed(1)}%`);
            signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
            signal.reasoning.push(`Target: 100% (market resolution)`);
            signal.reasoning.push(`Stop: ${(stopLoss * 100).toFixed(0)}%`);
            signal.reasoning.push(`Risk/Reward: ${riskReward.toFixed(2)}:1`);
            
            if (isTrending) signal.reasoning.push(`✓ Odds trending UP`);
            if (isPriceConsistent) signal.reasoning.push(`✓ Price consistently above strike`);
            if (absDeviation >= sniper.PREFERRED_PRICE_DEVIATION) {
              signal.reasoning.push(`✓ Strong deviation ($${absDeviation.toFixed(0)})`);
            }
            
            return signal;
          }
        }
      }
      
      // DOWN Sniper
      if (inTimeWindow && hasDeviation && priceDeviation < 0) {
        const inEntryRange = oddsDown >= sniper.PREFERRED_ENTRY_MIN && 
                            oddsDown <= sniper.PREFERRED_ENTRY_MAX;
        
        if (inEntryRange) {
          const stopLoss = calculateStopLoss(oddsDown, sniper);
          const riskReward = calculateRiskReward(oddsDown, sniper.TARGET, stopLoss);
          const isTrending = this.analyzer.isOddsTrending('DOWN');
          const isPriceConsistent = this.analyzer.isPriceConsistent('DOWN');
          
          if (riskReward >= this.config.MIN_RISK_REWARD_RATIO) {
            const confidence = estimateConfidence(priceDeviation, timeRemainingMinutes, isTrending, sniper);
            
            signal.direction = 'DOWN';
            signal.confidence = confidence;
            signal.entryPrice = bestAskDown || oddsDown;
            signal.rule = 'MOMENTUM_SNIPER_DOWN';
            signal.stopLoss = stopLoss;
            signal.profitTarget = sniper.TARGET;
            signal.riskReward = riskReward;
            
            signal.reasoning.push(`🎯 MOMENTUM SNIPER DOWN`);
            signal.reasoning.push(`Price: $${absDeviation.toFixed(0)} below strike`);
            signal.reasoning.push(`Entry: ${(oddsDown * 100).toFixed(1)}%`);
            signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
            signal.reasoning.push(`Target: 100% (market resolution)`);
            signal.reasoning.push(`Stop: ${(stopLoss * 100).toFixed(0)}%`);
            signal.reasoning.push(`Risk/Reward: ${riskReward.toFixed(2)}:1`);
            
            if (isTrending) signal.reasoning.push(`✓ Odds trending DOWN`);
            if (isPriceConsistent) signal.reasoning.push(`✓ Price consistently below strike`);
            if (absDeviation >= sniper.PREFERRED_PRICE_DEVIATION) {
              signal.reasoning.push(`✓ Strong deviation ($${absDeviation.toFixed(0)})`);
            }
            
            return signal;
          }
        }
      }
    }
    
    // ========================================
    // STRATEGY 2: EARLY BIRD
    // Enter early at neutral odds with price signal
    // ========================================
    const earlyBird = this.config.EARLY_BIRD;
    if (earlyBird.ENABLED && priceDeviationPercent !== null) {
      
      const neutralMin = earlyBird.NEUTRAL_ODDS_CENTER - earlyBird.NEUTRAL_ODDS_RANGE;
      const neutralMax = earlyBird.NEUTRAL_ODDS_CENTER + earlyBird.NEUTRAL_ODDS_RANGE;
      const isNeutralOdds = oddsUp >= neutralMin && oddsUp <= neutralMax;
      const hasEnoughTime = timeRemainingMinutes >= earlyBird.MIN_TIME;
      
      if (isNeutralOdds && hasEnoughTime) {
        
        // UP signal
        if (priceDeviationPercent > earlyBird.MIN_PRICE_SIGNAL_PERCENT) {
          const isPriceConsistent = this.analyzer.isPriceConsistent('UP');
          let confidence = 0.65;
          if (priceDeviationPercent >= earlyBird.PREFERRED_PRICE_SIGNAL) confidence += 0.10;
          if (isPriceConsistent) confidence += 0.05;
          
          signal.direction = 'UP';
          signal.confidence = confidence;
          signal.entryPrice = bestAskUp || oddsUp;
          signal.rule = 'EARLY_BIRD_UP';
          signal.stopLoss = null;
          signal.profitTarget = earlyBird.TARGET;
          signal.riskReward = null; // No stop = can't calculate
          
          signal.reasoning.push(`🐦 EARLY BIRD UP`);
          signal.reasoning.push(`Price: ${(priceDeviationPercent * 100).toFixed(3)}% above strike`);
          signal.reasoning.push(`Odds: ${(oddsUp * 100).toFixed(1)}% (neutral)`);
          signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
          signal.reasoning.push(`Target: 100% (market resolution)`);
          signal.reasoning.push(`Stop: None (time exit only)`);
          
          if (isPriceConsistent) signal.reasoning.push(`✓ Price consistently above strike`);
          
          return signal;
        }
        
        // DOWN signal
        if (priceDeviationPercent < -earlyBird.MIN_PRICE_SIGNAL_PERCENT) {
          const isPriceConsistent = this.analyzer.isPriceConsistent('DOWN');
          let confidence = 0.65;
          if (Math.abs(priceDeviationPercent) >= earlyBird.PREFERRED_PRICE_SIGNAL) confidence += 0.10;
          if (isPriceConsistent) confidence += 0.05;
          
          signal.direction = 'DOWN';
          signal.confidence = confidence;
          signal.entryPrice = bestAskDown || oddsDown;
          signal.rule = 'EARLY_BIRD_DOWN';
          signal.stopLoss = null;
          signal.profitTarget = earlyBird.TARGET;
          signal.riskReward = null;
          
          signal.reasoning.push(`🐦 EARLY BIRD DOWN`);
          signal.reasoning.push(`Price: ${(Math.abs(priceDeviationPercent) * 100).toFixed(3)}% below strike`);
          signal.reasoning.push(`Odds: ${(oddsDown * 100).toFixed(1)}% (neutral)`);
          signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
          signal.reasoning.push(`Target: 100% (market resolution)`);
          signal.reasoning.push(`Stop: None (time exit only)`);
          
          if (isPriceConsistent) signal.reasoning.push(`✓ Price consistently below strike`);
          
          return signal;
        }
      }
    }
    
    return signal;
  }
  
  /**
   * Check exit signal
   */
  checkExitSignal(position, marketData) {
    const { oddsUp, timeRemainingMinutes } = marketData;
    const { direction, entryOdds, stopLoss, profitTarget } = position;
    
    const exitSignal = {
      shouldExit: false,
      reason: null,
      currentPnL: null
    };
    
    const currentOdds = direction === 'UP' ? oddsUp : (1 - oddsUp);
    exitSignal.currentPnL = (currentOdds - entryOdds) / entryOdds;
    
    // Exit 1: PROFIT TARGET (usually 100%)
    const target = profitTarget || 1.00;
    if (currentOdds >= target) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Profit target: ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    // Exit 2: STOP LOSS (if applicable)
    if (stopLoss && currentOdds <= stopLoss) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Stop loss: ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    // Exit 3: TIME EXPIRY
    if (timeRemainingMinutes <= this.config.TIME_EXIT) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Time exit: ${timeRemainingMinutes.toFixed(1)} min`;
      return exitSignal;
    }
    
    return exitSignal;
  }
  
  getSummary() {
    return {
      modelName: 'polybot-mindv11',
      version: '11.0.0',
      strategy: 'Adaptive Edge',
      description: 'Flexible, adaptive strategy with dynamic risk/reward calculation',
      philosophy: [
        'Flexible rules, not rigid thresholds',
        'Dynamic risk/reward based on conditions',
        'Target 100% (market resolution) to maximize gains',
        'Stop loss gives room but limits catastrophic losses'
      ],
      strategies: [
        {
          name: 'Momentum Sniper',
          entry: '65-85% odds (flexible)',
          target: '100%',
          stopLoss: '15% below entry (min 40%)',
          trigger: 'Price deviation + odds momentum'
        },
        {
          name: 'Early Bird',
          entry: '42-58% odds (neutral)',
          target: '100%',
          stopLoss: 'None (time exit)',
          trigger: 'Price signal + enough time'
        }
      ]
    };
  }
}

module.exports = {
  SignalGenerator,
  MarketAnalyzer,
  CONFIG,
  calculateStopLoss,
  calculateRiskReward
};

// If run directly
if (require.main === module) {
  console.log(`${colors.bold}${colors.blue}╔═══════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}║        POLYBOT-MINDV11 - "Adaptive Edge" Strategy             ║${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  const generator = new SignalGenerator();
  const summary = generator.getSummary();
  
  console.log(`${colors.cyan}Model:${colors.reset} ${summary.modelName} v${summary.version}`);
  console.log(`${colors.cyan}Strategy:${colors.reset} ${summary.strategy}`);
  console.log(`${colors.dim}${summary.description}${colors.reset}`);
  console.log('');
  
  console.log(`${colors.yellow}DESIGN PHILOSOPHY:${colors.reset}`);
  for (const p of summary.philosophy) {
    console.log(`  • ${p}`);
  }
  console.log('');
  
  console.log(`${colors.yellow}STRATEGIES:${colors.reset}`);
  for (const strat of summary.strategies) {
    console.log(`\n  ${colors.bold}${strat.name}${colors.reset}`);
    console.log(`     Entry: ${strat.entry}`);
    console.log(`     Target: ${strat.target}`);
    console.log(`     Stop: ${strat.stopLoss}`);
    console.log(`     Trigger: ${strat.trigger}`);
  }
  console.log('');
  
  console.log(`${colors.yellow}EXAMPLE RISK/REWARD:${colors.reset}`);
  const examples = [
    { entry: 0.70, stop: 0.55 },
    { entry: 0.75, stop: 0.60 },
    { entry: 0.80, stop: 0.65 }
  ];
  for (const ex of examples) {
    const rr = calculateRiskReward(ex.entry, 1.00, ex.stop);
    const gain = ((1.00 - ex.entry) / ex.entry * 100).toFixed(1);
    const loss = ((ex.entry - ex.stop) / ex.entry * 100).toFixed(1);
    console.log(`  Entry ${(ex.entry * 100)}% → Target 100% (+${gain}%) | Stop ${(ex.stop * 100)}% (-${loss}%) | R:R ${rr.toFixed(2)}:1`);
  }
  console.log('');
}
