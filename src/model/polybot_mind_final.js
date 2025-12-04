/**
 * POLYBOT-MIND FINAL - Production Ready Model
 * 
 * COMBINES:
 * - V6 "Early Bird" (proven profitable +0.40%)
 * - Consolidation insights (enter when momentum confirmed)
 * - NO stop loss (odds volatility is noise, price signal is edge)
 * - Target 100% (market resolution)
 * - BTCMIND integration for directional confirmation
 * 
 * KEY LEARNINGS FROM V1-V11:
 * ==========================
 * 1. Stop losses HURT performance (V11: -24%, V4/V5/V7 all negative)
 * 2. V6 (no stop, neutral entry) was consistently profitable
 * 3. Price deviation is the strongest predictor
 * 4. Let trades resolve - don't cut on volatility
 * 5. Consolidation happens in 4-8 min window
 * 
 * TWO STRATEGIES:
 * 1. EARLY BIRD: Enter at neutral odds (45-55%) with price signal
 * 2. CONSOLIDATION: Enter at 70-85% when price strongly confirms
 * 
 * BTCMIND INTEGRATION:
 * - Get directional bias from BTC market analysis
 * - Boost confidence when BTCMIND confirms direction
 * - Reduce confidence when BTCMIND contradicts
 * 
 * BOTH: No stop loss, target 100%, time exit at 1 min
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

// Try to load BTCMIND for directional insights
let btcMind = null;
try {
  btcMind = require('./polybot_btcmind_v1');
} catch (e) {
  // BTCMIND not available - will work without it
}

/**
 * Model Configuration
 */
const CONFIG = {
  // ============================================
  // STRATEGY 1: EARLY BIRD (from V6)
  // Enter early at neutral odds with price signal
  // ============================================
  EARLY_BIRD: {
    ENABLED: true,
    ODDS_MIN: 0.42,
    ODDS_MAX: 0.58,
    MIN_PRICE_SIGNAL_PERCENT: 0.0015,  // 0.15% price deviation
    MIN_TIME: 10,
    TARGET: 1.00,
    STOP_LOSS: null  // NO STOP LOSS
  },
  
  // ============================================
  // STRATEGY 2: CONSOLIDATION RIDE
  // Enter when consolidation is confirmed by price
  // ============================================
  CONSOLIDATION: {
    ENABLED: true,
    ODDS_MIN: 0.70,
    ODDS_MAX: 0.88,
    MIN_PRICE_DEVIATION: 120,          // $120+ price deviation
    MIN_TIME: 4,
    MAX_TIME: 10,
    TARGET: 1.00,
    STOP_LOSS: null  // NO STOP LOSS - trust the consolidation
  },
  
  // ============================================
  // GLOBAL
  // ============================================
  TIME_EXIT: 1.0,
  MAX_SPREAD: 0.03
};

/**
 * Market Analyzer
 */
class MarketAnalyzer {
  constructor() {
    this.history = [];
    this.maxHistory = 20;
    this.lastSignalTime = null;
    this.cooldownMinutes = 2;  // Don't signal again within 2 min
  }
  
  addSnapshot(snapshot) {
    this.history.push({ timestamp: Date.now(), ...snapshot });
    if (this.history.length > this.maxHistory) this.history.shift();
  }
  
  getPriceDeviation(btcPrice, strikePrice) {
    if (!btcPrice || !strikePrice) return null;
    return btcPrice - strikePrice;
  }
  
  getPriceDeviationPercent(btcPrice, strikePrice) {
    if (!btcPrice || !strikePrice) return null;
    return (btcPrice - strikePrice) / strikePrice;
  }
  
  isOnCooldown(currentTime) {
    if (!this.lastSignalTime) return false;
    return (currentTime - this.lastSignalTime) < this.cooldownMinutes;
  }
  
  recordSignal(time) {
    this.lastSignalTime = time;
  }
  
  // Check if price has been consistently on one side
  isPriceConsistent(direction, lookback = 3) {
    if (this.history.length < lookback) return true;
    const recent = this.history.slice(-lookback);
    let consistent = 0;
    for (const s of recent) {
      if (!s.btcPrice || !s.strikePrice) continue;
      const dev = s.btcPrice - s.strikePrice;
      if (direction === 'UP' && dev > 0) consistent++;
      if (direction === 'DOWN' && dev < 0) consistent++;
    }
    return consistent >= lookback - 1;
  }
}

/**
 * Signal Generator - Final Production Model
 */
class SignalGenerator {
  constructor(config = CONFIG) {
    this.config = config;
    this.analyzer = new MarketAnalyzer();
    this.activePosition = null;
    this.useBTCMind = true;  // Enable BTCMIND integration
  }
  
  /**
   * Get directional bias from BTCMIND
   */
  getBTCMindBias() {
    if (!this.useBTCMind || !btcMind) {
      return null;
    }
    
    try {
      return btcMind.getDirectionalBias();
    } catch (e) {
      return null;
    }
  }
  
  /**
   * Adjust confidence based on BTCMIND
   */
  adjustConfidenceWithBTCMind(direction, baseConfidence) {
    const bias = this.getBTCMindBias();
    if (!bias) return { confidence: baseConfidence, btcMindUsed: false };
    
    let adjustedConfidence = baseConfidence;
    let btcMindNote = '';
    
    if (bias.direction === direction) {
      // BTCMIND confirms our direction
      const boost = Math.min(bias.confidence * 0.15, 0.10);
      adjustedConfidence += boost;
      btcMindNote = `BTCMIND confirms ${direction} (+${(boost * 100).toFixed(0)}%)`;
    } else if (bias.direction !== 'NEUTRAL' && bias.direction !== direction) {
      // BTCMIND contradicts our direction
      const penalty = Math.min(bias.confidence * 0.10, 0.08);
      adjustedConfidence -= penalty;
      btcMindNote = `BTCMIND suggests ${bias.direction} (-${(penalty * 100).toFixed(0)}%)`;
    } else {
      btcMindNote = 'BTCMIND neutral';
    }
    
    return {
      confidence: Math.min(Math.max(adjustedConfidence, 0.50), 0.95),
      btcMindUsed: true,
      btcMindDirection: bias.direction,
      btcMindConfidence: bias.confidence,
      btcMindNote
    };
  }
  
  generateSignal(marketData) {
    const {
      oddsUp,
      timeRemainingMinutes,
      btcPrice,
      strikePrice,
      spreadUp,
      spreadDown,
      bestAskUp,
      bestAskDown
    } = marketData;
    
    this.analyzer.addSnapshot(marketData);
    
    const signal = {
      direction: null,
      confidence: 0,
      entryPrice: null,
      reasoning: [],
      rule: null,
      stopLoss: null,
      target: null
    };
    
    // Validate
    if (!oddsUp || oddsUp <= 0 || oddsUp >= 1) return signal;
    if (!timeRemainingMinutes || timeRemainingMinutes < 0) return signal;
    
    // Skip if we have active position
    if (this.activePosition) return signal;
    
    // Cooldown check
    if (this.analyzer.isOnCooldown(timeRemainingMinutes)) return signal;
    
    const oddsDown = 1 - oddsUp;
    const priceDeviation = this.analyzer.getPriceDeviation(btcPrice, strikePrice);
    const priceDeviationPercent = this.analyzer.getPriceDeviationPercent(btcPrice, strikePrice);
    const absDeviation = priceDeviation ? Math.abs(priceDeviation) : 0;
    
    // Spread check
    const spread = oddsUp > 0.5 ? spreadUp : spreadDown;
    if (spread && spread > this.config.MAX_SPREAD) {
      signal.reasoning.push(`Spread too wide: ${(spread * 100).toFixed(2)}%`);
      return signal;
    }
    
    // ========================================
    // STRATEGY 1: CONSOLIDATION RIDE
    // Higher priority - stronger signal
    // ========================================
    const cons = this.config.CONSOLIDATION;
    if (cons.ENABLED && priceDeviation !== null) {
      const inTime = timeRemainingMinutes >= cons.MIN_TIME && timeRemainingMinutes <= cons.MAX_TIME;
      const hasDeviation = absDeviation >= cons.MIN_PRICE_DEVIATION;
      
      // UP Consolidation
      if (inTime && hasDeviation && priceDeviation > 0 &&
          oddsUp >= cons.ODDS_MIN && oddsUp <= cons.ODDS_MAX) {
        
        if (this.analyzer.isPriceConsistent('UP')) {
          // Adjust confidence with BTCMIND
          const btcAdjust = this.adjustConfidenceWithBTCMind('UP', 0.80);
          
          signal.direction = 'UP';
          signal.confidence = btcAdjust.confidence;
          signal.entryPrice = bestAskUp || oddsUp;
          signal.rule = 'CONSOLIDATION_UP';
          signal.target = cons.TARGET;
          signal.stopLoss = null;
          
          signal.reasoning.push(`🎯 CONSOLIDATION UP`);
          signal.reasoning.push(`Price: $${absDeviation.toFixed(0)} above strike`);
          signal.reasoning.push(`Odds: ${(oddsUp * 100).toFixed(1)}%`);
          signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
          if (btcAdjust.btcMindUsed) {
            signal.reasoning.push(`📊 ${btcAdjust.btcMindNote}`);
          }
          signal.reasoning.push(`Target: 100% | Stop: NONE`);
          
          this.analyzer.recordSignal(timeRemainingMinutes);
          return signal;
        }
      }
      
      // DOWN Consolidation
      if (inTime && hasDeviation && priceDeviation < 0 &&
          oddsDown >= cons.ODDS_MIN && oddsDown <= cons.ODDS_MAX) {
        
        if (this.analyzer.isPriceConsistent('DOWN')) {
          // Adjust confidence with BTCMIND
          const btcAdjust = this.adjustConfidenceWithBTCMind('DOWN', 0.80);
          
          signal.direction = 'DOWN';
          signal.confidence = btcAdjust.confidence;
          signal.entryPrice = bestAskDown || oddsDown;
          signal.rule = 'CONSOLIDATION_DOWN';
          signal.target = cons.TARGET;
          signal.stopLoss = null;
          
          signal.reasoning.push(`🎯 CONSOLIDATION DOWN`);
          signal.reasoning.push(`Price: $${absDeviation.toFixed(0)} below strike`);
          signal.reasoning.push(`Odds: ${(oddsDown * 100).toFixed(1)}%`);
          signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
          if (btcAdjust.btcMindUsed) {
            signal.reasoning.push(`📊 ${btcAdjust.btcMindNote}`);
          }
          signal.reasoning.push(`Target: 100% | Stop: NONE`);
          
          this.analyzer.recordSignal(timeRemainingMinutes);
          return signal;
        }
      }
    }
    
    // ========================================
    // STRATEGY 2: EARLY BIRD
    // Enter at neutral odds with price signal
    // ========================================
    const early = this.config.EARLY_BIRD;
    if (early.ENABLED && priceDeviationPercent !== null) {
      const isNeutral = oddsUp >= early.ODDS_MIN && oddsUp <= early.ODDS_MAX;
      const hasTime = timeRemainingMinutes >= early.MIN_TIME;
      
      if (isNeutral && hasTime) {
        // UP signal
        if (priceDeviationPercent > early.MIN_PRICE_SIGNAL_PERCENT) {
          if (this.analyzer.isPriceConsistent('UP')) {
            // Adjust confidence with BTCMIND
            const btcAdjust = this.adjustConfidenceWithBTCMind('UP', 0.70);
            
            signal.direction = 'UP';
            signal.confidence = btcAdjust.confidence;
            signal.entryPrice = bestAskUp || oddsUp;
            signal.rule = 'EARLY_BIRD_UP';
            signal.target = early.TARGET;
            signal.stopLoss = null;
            
            signal.reasoning.push(`🐦 EARLY BIRD UP`);
            signal.reasoning.push(`Price: ${(priceDeviationPercent * 100).toFixed(3)}% above strike`);
            signal.reasoning.push(`Odds: ${(oddsUp * 100).toFixed(1)}% (neutral)`);
            signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
            if (btcAdjust.btcMindUsed) {
              signal.reasoning.push(`📊 ${btcAdjust.btcMindNote}`);
            }
            signal.reasoning.push(`Target: 100% | Stop: NONE`);
            
            this.analyzer.recordSignal(timeRemainingMinutes);
            return signal;
          }
        }
        
        // DOWN signal
        if (priceDeviationPercent < -early.MIN_PRICE_SIGNAL_PERCENT) {
          if (this.analyzer.isPriceConsistent('DOWN')) {
            // Adjust confidence with BTCMIND
            const btcAdjust = this.adjustConfidenceWithBTCMind('DOWN', 0.70);
            
            signal.direction = 'DOWN';
            signal.confidence = btcAdjust.confidence;
            signal.entryPrice = bestAskDown || oddsDown;
            signal.rule = 'EARLY_BIRD_DOWN';
            signal.target = early.TARGET;
            signal.stopLoss = null;
            
            signal.reasoning.push(`🐦 EARLY BIRD DOWN`);
            signal.reasoning.push(`Price: ${(Math.abs(priceDeviationPercent) * 100).toFixed(3)}% below strike`);
            signal.reasoning.push(`Odds: ${(oddsDown * 100).toFixed(1)}% (neutral)`);
            signal.reasoning.push(`Time: ${timeRemainingMinutes.toFixed(1)} min`);
            if (btcAdjust.btcMindUsed) {
              signal.reasoning.push(`📊 ${btcAdjust.btcMindNote}`);
            }
            signal.reasoning.push(`Target: 100% | Stop: NONE`);
            
            this.analyzer.recordSignal(timeRemainingMinutes);
            return signal;
          }
        }
      }
    }
    
    return signal;
  }
  
  checkExitSignal(position, marketData) {
    const { oddsUp, timeRemainingMinutes } = marketData;
    const { direction, entryOdds, target } = position;
    
    const exitSignal = { shouldExit: false, reason: null, currentPnL: null };
    
    const currentOdds = direction === 'UP' ? oddsUp : (1 - oddsUp);
    exitSignal.currentPnL = (currentOdds - entryOdds) / entryOdds;
    
    // Exit 1: Target (100%)
    if (currentOdds >= (target || 1.00)) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Target: ${(currentOdds * 100).toFixed(1)}%`;
      return exitSignal;
    }
    
    // Exit 2: Time
    if (timeRemainingMinutes <= this.config.TIME_EXIT) {
      exitSignal.shouldExit = true;
      exitSignal.reason = `Time exit: ${timeRemainingMinutes.toFixed(1)} min`;
      return exitSignal;
    }
    
    // NO STOP LOSS - trust the signal
    
    return exitSignal;
  }
  
  setActivePosition(position) {
    this.activePosition = position;
  }
  
  clearActivePosition() {
    this.activePosition = null;
  }
  
  getSummary() {
    return {
      modelName: 'polybot-mind-final',
      version: '1.0.0',
      strategy: 'V6 + Consolidation',
      description: 'Production model combining Early Bird + Consolidation insights',
      rules: {
        earlyBird: {
          entry: '42-58% odds',
          trigger: '0.15%+ price signal',
          time: '10+ min',
          target: '100%',
          stop: 'NONE'
        },
        consolidation: {
          entry: '70-88% odds',
          trigger: '$120+ price deviation',
          time: '4-10 min',
          target: '100%',
          stop: 'NONE'
        }
      },
      keyPrinciples: [
        'NO stop loss - odds volatility is noise',
        'Price deviation is the edge',
        'Let trades resolve to market expiry',
        'Target 100% (market resolution)'
      ]
    };
  }
}

module.exports = { SignalGenerator, MarketAnalyzer, CONFIG };

// Display model info
if (require.main === module) {
  console.log(`${colors.bold}${colors.green}╔═══════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bold}${colors.green}║       POLYBOT-MIND FINAL - Production Ready                   ║${colors.reset}`);
  console.log(`${colors.bold}${colors.green}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  const gen = new SignalGenerator();
  const s = gen.getSummary();
  
  console.log(`${colors.cyan}Model:${colors.reset} ${s.modelName} v${s.version}`);
  console.log(`${colors.dim}${s.description}${colors.reset}`);
  console.log('');
  
  console.log(`${colors.yellow}STRATEGIES:${colors.reset}`);
  console.log(`\n  ${colors.bold}1. Early Bird${colors.reset}`);
  console.log(`     Entry: ${s.rules.earlyBird.entry}`);
  console.log(`     Trigger: ${s.rules.earlyBird.trigger}`);
  console.log(`     Time: ${s.rules.earlyBird.time}`);
  console.log(`     Target: ${s.rules.earlyBird.target} | Stop: ${s.rules.earlyBird.stop}`);
  
  console.log(`\n  ${colors.bold}2. Consolidation${colors.reset}`);
  console.log(`     Entry: ${s.rules.consolidation.entry}`);
  console.log(`     Trigger: ${s.rules.consolidation.trigger}`);
  console.log(`     Time: ${s.rules.consolidation.time}`);
  console.log(`     Target: ${s.rules.consolidation.target} | Stop: ${s.rules.consolidation.stop}`);
  console.log('');
  
  console.log(`${colors.yellow}KEY PRINCIPLES:${colors.reset}`);
  for (const p of s.keyPrinciples) {
    console.log(`  • ${p}`);
  }
  console.log('');
}

