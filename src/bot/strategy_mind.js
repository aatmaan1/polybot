/**
 * STRATEGY MIND - Trading strategy using POLYBOT-MIND FINAL
 * 
 * Replaces the old Module 2 strategy with POLYBOT-MIND FINAL
 * Integrates with BTCMIND for directional confirmation
 * 
 * This module converts market data → trading signals using the
 * data-driven strategies developed from historical analysis.
 */

const { SignalGenerator } = require('../model/polybot_mind_final');

// Create singleton signal generator
const signalGenerator = new SignalGenerator();

/**
 * Process market data and generate trading signal using POLYBOT-MIND FINAL
 * 
 * @param {object} marketData - Current market snapshot
 * @param {object} options - Additional context
 * @returns {object} Trading signal with reasoning
 */
function processSignal(marketData, options = {}) {
  const {
    oddsUp,
    oddsDown,
    btcPrice,
    strikePrice,
    timeRemainingMs,
    marketDurationMs,
    spreadUp,
    spreadDown,
    bestBidUp,
    bestAskUp,
    bestBidDown,
    bestAskDown,
    priceVsStrike,
    priceVsStrikePercent
  } = marketData;
  
  // Calculate time remaining in minutes
  const timeRemainingMinutes = timeRemainingMs ? timeRemainingMs / 60000 : 15;
  
  // Build market snapshot for POLYBOT-MIND FINAL
  const snapshot = {
    timestamp: Date.now(),
    oddsUp: oddsUp ?? 0.5,
    oddsDown: oddsDown ?? 0.5,
    btcPrice,
    strikePrice,
    timeRemainingMinutes,
    spreadUp: spreadUp ?? 0.02,
    spreadDown: spreadDown ?? 0.02,
    bestBidUp,
    bestAskUp,
    bestBidDown,
    bestAskDown,
    priceVsStrike: priceVsStrike ?? (btcPrice && strikePrice ? btcPrice - strikePrice : null),
    priceVsStrikePercent: priceVsStrikePercent ?? (btcPrice && strikePrice ? ((btcPrice - strikePrice) / strikePrice) * 100 : null)
  };
  
  // Generate signal using POLYBOT-MIND FINAL
  const signal = signalGenerator.generateSignal(snapshot);
  
  // If no signal, return a NO_TRADE result
  if (!signal || !signal.direction) {
    return {
      action: 'NO_TRADE',
      direction: null,
      confidence: 0,
      rule: signal?.rule || 'NO_SIGNAL',
      reasoning: signal?.reasoning || ['No trading opportunity detected'],
      warnings: signal?.warnings || [],
      edge: {
        action: 'NO_TRADE',
        edgeUp: 0,
        edgeDown: 0,
        pUp: oddsUp,
        pmUp: oddsUp,
        stable: false,
        reason: signal?.reasoning?.[0] || 'No signal generated'
      },
      text: signal?.reasoning?.join('\n') || 'No trading opportunity detected',
      timestamp: Date.now()
    };
  }
  
  // Convert POLYBOT-MIND signal to trading action
  const action = signal.direction === 'UP' ? 'BUY_UP' : 
                 signal.direction === 'DOWN' ? 'BUY_DOWN' : 'NO_TRADE';
  
  // Calculate edge based on confidence and target
  const entryOdds = signal.direction === 'UP' ? oddsUp : oddsDown;
  const targetOdds = signal.target || 1.0;
  const edgeValue = (targetOdds - entryOdds) * signal.confidence;
  
  return {
    action,
    direction: signal.direction,
    confidence: signal.confidence,
    rule: signal.rule,
    entry: signal.entry,
    target: signal.target,
    stopLoss: signal.stopLoss,
    reasoning: signal.reasoning || [],
    warnings: signal.warnings || [],
    
    // Legacy edge format for compatibility with existing code
    edge: {
      action,
      edgeUp: signal.direction === 'UP' ? edgeValue : 0,
      edgeDown: signal.direction === 'DOWN' ? edgeValue : 0,
      pUp: oddsUp,
      pmUp: oddsUp,
      stable: signal.confidence >= 0.65, // Consider stable if confidence is high
      reason: signal.reasoning?.join(' | ') || signal.rule,
      
      // POLYBOT-MIND specific fields
      mindSignal: signal,
      strategy: signal.rule,
      confidence: signal.confidence
    },
    
    // Human-readable text
    text: formatSignalText(signal, snapshot),
    
    timestamp: Date.now()
  };
}

/**
 * Format signal as human-readable text
 */
function formatSignalText(signal, snapshot) {
  const lines = [];
  
  lines.push('═══════════════════════════════════════════════════════════════');
  lines.push('  POLYBOT-MIND FINAL - Trading Signal');
  lines.push('═══════════════════════════════════════════════════════════════');
  lines.push('');
  
  if (!signal || !signal.direction) {
    lines.push('  📊 No trading opportunity detected');
    if (signal?.reasoning) {
      signal.reasoning.forEach(r => lines.push(`     ${r}`));
    }
  } else {
    const dirEmoji = signal.direction === 'UP' ? '🟢' : '🔴';
    lines.push(`  ${dirEmoji} Signal: ${signal.direction}`);
    lines.push(`  📈 Strategy: ${signal.rule}`);
    lines.push(`  🎯 Confidence: ${(signal.confidence * 100).toFixed(0)}%`);
    lines.push(`  💰 Entry: ${(signal.entry * 100).toFixed(1)}%`);
    lines.push(`  🎯 Target: ${(signal.target * 100).toFixed(0)}%`);
    lines.push(`  🛑 Stop: ${signal.stopLoss ? (signal.stopLoss * 100).toFixed(0) + '%' : 'NONE'}`);
    lines.push('');
    lines.push('  Reasoning:');
    if (signal.reasoning) {
      signal.reasoning.forEach(r => lines.push(`    • ${r}`));
    }
  }
  
  lines.push('');
  lines.push('═══════════════════════════════════════════════════════════════');
  
  // Add market context
  lines.push('');
  lines.push('  📊 Market Context:');
  lines.push(`     BTC Price: $${snapshot.btcPrice?.toLocaleString() || 'N/A'}`);
  lines.push(`     Strike: $${snapshot.strikePrice?.toLocaleString() || 'N/A'}`);
  if (snapshot.priceVsStrike !== null) {
    const sign = snapshot.priceVsStrike >= 0 ? '+' : '';
    lines.push(`     Deviation: ${sign}$${snapshot.priceVsStrike?.toFixed(2)} (${sign}${(snapshot.priceVsStrikePercent || 0).toFixed(3)}%)`);
  }
  lines.push(`     Time: ${snapshot.timeRemainingMinutes?.toFixed(1)} min remaining`);
  lines.push(`     Odds: UP ${(snapshot.oddsUp * 100).toFixed(1)}% | DOWN ${(snapshot.oddsDown * 100).toFixed(1)}%`);
  
  return lines.join('\n');
}

/**
 * Check if an active position should be exited
 * 
 * @param {object} position - Active position
 * @param {object} marketData - Current market data
 * @returns {object|null} Exit signal or null
 */
function checkExit(position, marketData) {
  const timeRemainingMinutes = marketData.timeRemainingMs ? marketData.timeRemainingMs / 60000 : 15;
  const oddsUp = marketData.oddsUp ?? 0.5;
  
  const exitSignal = signalGenerator.checkExit(position, {
    oddsUp,
    timeRemainingMinutes
  });
  
  return exitSignal;
}

/**
 * Get the signal generator's configuration
 */
function getConfig() {
  return signalGenerator.config;
}

/**
 * Get model information
 */
function getModelInfo() {
  return {
    name: 'POLYBOT-MIND FINAL',
    version: '1.0.0',
    strategies: ['EARLY_BIRD', 'CONSOLIDATION'],
    features: [
      'No stop loss (odds volatility is noise)',
      'Price deviation is the edge',
      'BTCMIND integration for directional confirmation',
      'Target 100% (market resolution)'
    ]
  };
}

// Legacy compatibility - processEdge wrapper
function processEdge(prediction, marketOdds, options = {}) {
  const marketData = {
    oddsUp: marketOdds,
    oddsDown: 1 - marketOdds,
    btcPrice: options.currentPrice || prediction?.currentPrice,
    strikePrice: options.strikePrice || prediction?.strikePrice,
    timeRemainingMs: options.timeRemainingMs,
    marketDurationMs: options.marketDurationMs,
    spreadUp: options.orderbookUp?.spread ?? 0.02,
    spreadDown: options.orderbookDown?.spread ?? 0.02,
    bestBidUp: options.orderbookUp?.bestBid,
    bestAskUp: options.orderbookUp?.bestAsk,
    bestBidDown: options.orderbookDown?.bestBid,
    bestAskDown: options.orderbookDown?.bestAsk
  };
  
  return processSignal(marketData, options);
}

module.exports = {
  processSignal,
  processEdge,  // Legacy compatibility
  checkExit,
  getConfig,
  getModelInfo,
  signalGenerator
};

