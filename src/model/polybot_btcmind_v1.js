/**
 * POLYBOT-BTCMIND V1
 * 
 * Analyzes live BTC market data from Module 1 to provide directional insights
 * that complement POLYBOT-MIND FINAL for better trade decisions.
 * 
 * DATA SOURCES (from Module 1):
 * - Real-time trades (last 1000)
 * - Multi-timeframe candles (1m, 15m, 1h, 4h, 1d, 1w, 1M)
 * - Orderbook depth (bids/asks)
 * 
 * INSIGHTS PROVIDED:
 * 1. Short-term momentum (1m, 15m candles)
 * 2. Trend alignment (multi-timeframe analysis)
 * 3. Volume analysis (buying vs selling pressure)
 * 4. Orderbook imbalance (bid/ask pressure)
 * 5. Volatility assessment
 * 6. Support/Resistance levels
 * 
 * OUTPUT: Directional bias (UP/DOWN/NEUTRAL) with confidence score
 */

const state = require('../data/state');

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
 * Technical Indicators
 */
class TechnicalAnalysis {
  
  /**
   * Calculate Simple Moving Average
   */
  static SMA(values, period) {
    if (values.length < period) return null;
    const slice = values.slice(-period);
    return slice.reduce((a, b) => a + b, 0) / period;
  }
  
  /**
   * Calculate Exponential Moving Average
   */
  static EMA(values, period) {
    if (values.length < period) return null;
    const k = 2 / (period + 1);
    let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
    for (let i = period; i < values.length; i++) {
      ema = values[i] * k + ema * (1 - k);
    }
    return ema;
  }
  
  /**
   * Calculate RSI (Relative Strength Index)
   */
  static RSI(closes, period = 14) {
    if (closes.length < period + 1) return null;
    
    let gains = 0;
    let losses = 0;
    
    for (let i = closes.length - period; i < closes.length; i++) {
      const change = closes[i] - closes[i - 1];
      if (change > 0) gains += change;
      else losses -= change;
    }
    
    const avgGain = gains / period;
    const avgLoss = losses / period;
    
    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return 100 - (100 / (1 + rs));
  }
  
  /**
   * Calculate MACD
   */
  static MACD(closes, fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
    if (closes.length < slowPeriod) return null;
    
    const fastEMA = this.EMA(closes, fastPeriod);
    const slowEMA = this.EMA(closes, slowPeriod);
    
    if (!fastEMA || !slowEMA) return null;
    
    const macdLine = fastEMA - slowEMA;
    
    // For signal line, we'd need historical MACD values
    // Simplified: just return MACD line direction
    return {
      macd: macdLine,
      histogram: macdLine, // Simplified
      bullish: macdLine > 0
    };
  }
  
  /**
   * Calculate Average True Range (ATR) for volatility
   */
  static ATR(candles, period = 14) {
    if (candles.length < period + 1) return null;
    
    const trueRanges = [];
    for (let i = 1; i < candles.length; i++) {
      const high = candles[i].high;
      const low = candles[i].low;
      const prevClose = candles[i - 1].close;
      
      const tr = Math.max(
        high - low,
        Math.abs(high - prevClose),
        Math.abs(low - prevClose)
      );
      trueRanges.push(tr);
    }
    
    return this.SMA(trueRanges.slice(-period), period);
  }
  
  /**
   * Detect trend direction using multiple MAs
   */
  static detectTrend(closes) {
    if (closes.length < 50) return { trend: 'NEUTRAL', strength: 0 };
    
    const sma10 = this.SMA(closes, 10);
    const sma20 = this.SMA(closes, 20);
    const sma50 = this.SMA(closes, 50);
    const currentPrice = closes[closes.length - 1];
    
    let bullishSignals = 0;
    let bearishSignals = 0;
    
    // Price vs MAs
    if (currentPrice > sma10) bullishSignals++; else bearishSignals++;
    if (currentPrice > sma20) bullishSignals++; else bearishSignals++;
    if (currentPrice > sma50) bullishSignals++; else bearishSignals++;
    
    // MA alignment
    if (sma10 > sma20) bullishSignals++; else bearishSignals++;
    if (sma20 > sma50) bullishSignals++; else bearishSignals++;
    
    const totalSignals = bullishSignals + bearishSignals;
    const strength = Math.abs(bullishSignals - bearishSignals) / totalSignals;
    
    if (bullishSignals > bearishSignals + 1) {
      return { trend: 'UP', strength };
    } else if (bearishSignals > bullishSignals + 1) {
      return { trend: 'DOWN', strength };
    }
    return { trend: 'NEUTRAL', strength: 0 };
  }
}

/**
 * BTCMind Analyzer
 */
class BTCMindAnalyzer {
  constructor() {
    this.lastAnalysis = null;
    this.analysisHistory = [];
    this.maxHistory = 100;
  }
  
  /**
   * Analyze short-term momentum from 1m candles
   */
  analyzeShortTermMomentum() {
    const candles1m = state.getRecentCandles('1m', 20);
    if (candles1m.length < 10) {
      return { direction: 'NEUTRAL', confidence: 0, reason: 'Insufficient 1m data' };
    }
    
    const closes = candles1m.map(c => c.close);
    const volumes = candles1m.map(c => c.volume);
    
    // Recent price change
    const recentChange = (closes[closes.length - 1] - closes[closes.length - 5]) / closes[closes.length - 5];
    
    // Volume trend
    const recentVolume = volumes.slice(-5).reduce((a, b) => a + b, 0);
    const priorVolume = volumes.slice(-10, -5).reduce((a, b) => a + b, 0);
    const volumeIncreasing = recentVolume > priorVolume;
    
    // RSI
    const rsi = TechnicalAnalysis.RSI(closes);
    
    let direction = 'NEUTRAL';
    let confidence = 0.5;
    const reasons = [];
    
    // Price momentum
    if (recentChange > 0.001) { // 0.1% up
      direction = 'UP';
      confidence += 0.1;
      reasons.push(`Price up ${(recentChange * 100).toFixed(2)}%`);
    } else if (recentChange < -0.001) {
      direction = 'DOWN';
      confidence += 0.1;
      reasons.push(`Price down ${(recentChange * 100).toFixed(2)}%`);
    }
    
    // Volume confirmation
    if (volumeIncreasing && direction !== 'NEUTRAL') {
      confidence += 0.1;
      reasons.push('Volume increasing');
    }
    
    // RSI
    if (rsi) {
      if (rsi > 60 && direction === 'UP') {
        confidence += 0.05;
        reasons.push(`RSI bullish: ${rsi.toFixed(1)}`);
      } else if (rsi < 40 && direction === 'DOWN') {
        confidence += 0.05;
        reasons.push(`RSI bearish: ${rsi.toFixed(1)}`);
      } else if (rsi > 70) {
        reasons.push(`RSI overbought: ${rsi.toFixed(1)}`);
      } else if (rsi < 30) {
        reasons.push(`RSI oversold: ${rsi.toFixed(1)}`);
      }
    }
    
    return {
      direction,
      confidence: Math.min(confidence, 0.95),
      reasons,
      metrics: { recentChange, volumeIncreasing, rsi }
    };
  }
  
  /**
   * Analyze 15m timeframe (matches Polymarket market duration)
   */
  analyze15mTimeframe() {
    const candles15m = state.getRecentCandles('15m', 20);
    if (candles15m.length < 5) {
      return { direction: 'NEUTRAL', confidence: 0, reason: 'Insufficient 15m data' };
    }
    
    const closes = candles15m.map(c => c.close);
    const highs = candles15m.map(c => c.high);
    const lows = candles15m.map(c => c.low);
    
    // Trend detection
    const trend = TechnicalAnalysis.detectTrend(closes);
    
    // MACD
    const macd = TechnicalAnalysis.MACD(closes);
    
    // Recent candle analysis
    const lastCandle = candles15m[candles15m.length - 1];
    const candleBody = lastCandle.close - lastCandle.open;
    const isBullishCandle = candleBody > 0;
    
    // Support/Resistance
    const recentHigh = Math.max(...highs.slice(-5));
    const recentLow = Math.min(...lows.slice(-5));
    const currentPrice = closes[closes.length - 1];
    const distanceToHigh = (recentHigh - currentPrice) / currentPrice;
    const distanceToLow = (currentPrice - recentLow) / currentPrice;
    
    let direction = trend.trend;
    let confidence = 0.5 + trend.strength * 0.2;
    const reasons = [];
    
    reasons.push(`15m trend: ${trend.trend}`);
    
    if (macd && macd.bullish && direction === 'UP') {
      confidence += 0.1;
      reasons.push('MACD bullish');
    } else if (macd && !macd.bullish && direction === 'DOWN') {
      confidence += 0.1;
      reasons.push('MACD bearish');
    }
    
    if (isBullishCandle && direction === 'UP') {
      confidence += 0.05;
      reasons.push('Bullish candle');
    } else if (!isBullishCandle && direction === 'DOWN') {
      confidence += 0.05;
      reasons.push('Bearish candle');
    }
    
    // Near support/resistance
    if (distanceToHigh < 0.001) {
      reasons.push('Near resistance');
    }
    if (distanceToLow < 0.001) {
      reasons.push('Near support');
    }
    
    return {
      direction,
      confidence: Math.min(confidence, 0.95),
      reasons,
      metrics: { trend, macd, recentHigh, recentLow, currentPrice }
    };
  }
  
  /**
   * Analyze higher timeframes for context
   */
  analyzeHigherTimeframes() {
    const results = {};
    const timeframes = ['1h', '4h', '1d'];
    
    for (const tf of timeframes) {
      const candles = state.getRecentCandles(tf, 20);
      if (candles.length < 5) {
        results[tf] = { direction: 'NEUTRAL', confidence: 0 };
        continue;
      }
      
      const closes = candles.map(c => c.close);
      const trend = TechnicalAnalysis.detectTrend(closes);
      
      results[tf] = {
        direction: trend.trend,
        confidence: trend.strength
      };
    }
    
    // Calculate alignment
    const directions = Object.values(results).map(r => r.direction);
    const upCount = directions.filter(d => d === 'UP').length;
    const downCount = directions.filter(d => d === 'DOWN').length;
    
    let alignment = 'NEUTRAL';
    let alignmentStrength = 0;
    
    if (upCount >= 2) {
      alignment = 'UP';
      alignmentStrength = upCount / timeframes.length;
    } else if (downCount >= 2) {
      alignment = 'DOWN';
      alignmentStrength = downCount / timeframes.length;
    }
    
    return {
      timeframes: results,
      alignment,
      alignmentStrength,
      reasons: [`HTF alignment: ${alignment} (${upCount} up, ${downCount} down)`]
    };
  }
  
  /**
   * Analyze orderbook for buy/sell pressure
   */
  analyzeOrderbook() {
    const depth = state.getOrderbook();
    if (!depth || !depth.bids || !depth.asks) {
      return { direction: 'NEUTRAL', confidence: 0, reason: 'No orderbook data' };
    }
    
    // Calculate total bid/ask volume
    const totalBidVolume = depth.bids.reduce((sum, [price, qty]) => sum + qty, 0);
    const totalAskVolume = depth.asks.reduce((sum, [price, qty]) => sum + qty, 0);
    
    // Imbalance ratio
    const imbalance = (totalBidVolume - totalAskVolume) / (totalBidVolume + totalAskVolume);
    
    let direction = 'NEUTRAL';
    let confidence = 0.5;
    const reasons = [];
    
    if (imbalance > 0.1) {
      direction = 'UP';
      confidence += Math.min(imbalance * 0.5, 0.2);
      reasons.push(`Bid pressure: ${(imbalance * 100).toFixed(1)}% imbalance`);
    } else if (imbalance < -0.1) {
      direction = 'DOWN';
      confidence += Math.min(Math.abs(imbalance) * 0.5, 0.2);
      reasons.push(`Ask pressure: ${(Math.abs(imbalance) * 100).toFixed(1)}% imbalance`);
    } else {
      reasons.push('Balanced orderbook');
    }
    
    return {
      direction,
      confidence: Math.min(confidence, 0.95),
      reasons,
      metrics: { totalBidVolume, totalAskVolume, imbalance }
    };
  }
  
  /**
   * Analyze recent trades for momentum
   */
  analyzeRecentTrades() {
    const trades = state.getRecentTrades(200);
    if (trades.length < 50) {
      return { direction: 'NEUTRAL', confidence: 0, reason: 'Insufficient trade data' };
    }
    
    // Calculate buy vs sell volume
    let buyVolume = 0;
    let sellVolume = 0;
    
    for (const trade of trades) {
      if (trade.isBuyerMaker) {
        sellVolume += trade.quantity * trade.price;
      } else {
        buyVolume += trade.quantity * trade.price;
      }
    }
    
    const totalVolume = buyVolume + sellVolume;
    const buyRatio = buyVolume / totalVolume;
    
    let direction = 'NEUTRAL';
    let confidence = 0.5;
    const reasons = [];
    
    if (buyRatio > 0.55) {
      direction = 'UP';
      confidence += (buyRatio - 0.5) * 0.5;
      reasons.push(`Buy pressure: ${(buyRatio * 100).toFixed(1)}%`);
    } else if (buyRatio < 0.45) {
      direction = 'DOWN';
      confidence += (0.5 - buyRatio) * 0.5;
      reasons.push(`Sell pressure: ${((1 - buyRatio) * 100).toFixed(1)}%`);
    } else {
      reasons.push('Balanced buy/sell');
    }
    
    return {
      direction,
      confidence: Math.min(confidence, 0.95),
      reasons,
      metrics: { buyVolume, sellVolume, buyRatio }
    };
  }
  
  /**
   * Calculate volatility
   */
  analyzeVolatility() {
    const candles15m = state.getRecentCandles('15m', 20);
    if (candles15m.length < 10) {
      return { level: 'UNKNOWN', atr: null };
    }
    
    const atr = TechnicalAnalysis.ATR(candles15m);
    const currentPrice = candles15m[candles15m.length - 1].close;
    const atrPercent = atr ? (atr / currentPrice) * 100 : null;
    
    let level = 'NORMAL';
    if (atrPercent > 1.0) level = 'HIGH';
    else if (atrPercent < 0.3) level = 'LOW';
    
    return {
      level,
      atr,
      atrPercent,
      reason: `ATR: ${atrPercent ? atrPercent.toFixed(2) : 'N/A'}%`
    };
  }
  
  /**
   * Generate combined directional insight
   */
  generateInsight() {
    const shortTerm = this.analyzeShortTermMomentum();
    const timeframe15m = this.analyze15mTimeframe();
    const higherTF = this.analyzeHigherTimeframes();
    const orderbook = this.analyzeOrderbook();
    const trades = this.analyzeRecentTrades();
    const volatility = this.analyzeVolatility();
    
    // Weight the signals
    const weights = {
      shortTerm: 0.20,
      timeframe15m: 0.30,  // Most relevant for 15m markets
      higherTF: 0.15,
      orderbook: 0.15,
      trades: 0.20
    };
    
    // Calculate weighted direction
    const signals = [
      { ...shortTerm, weight: weights.shortTerm, name: 'Short-term' },
      { ...timeframe15m, weight: weights.timeframe15m, name: '15m TF' },
      { direction: higherTF.alignment, confidence: higherTF.alignmentStrength, weight: weights.higherTF, name: 'Higher TF' },
      { ...orderbook, weight: weights.orderbook, name: 'Orderbook' },
      { ...trades, weight: weights.trades, name: 'Trades' }
    ];
    
    let upScore = 0;
    let downScore = 0;
    let totalWeight = 0;
    
    for (const signal of signals) {
      if (signal.direction === 'UP') {
        upScore += signal.confidence * signal.weight;
      } else if (signal.direction === 'DOWN') {
        downScore += signal.confidence * signal.weight;
      }
      totalWeight += signal.weight;
    }
    
    // Normalize
    upScore /= totalWeight;
    downScore /= totalWeight;
    
    // Determine final direction
    let direction = 'NEUTRAL';
    let confidence = 0.5;
    
    if (upScore > downScore + 0.1) {
      direction = 'UP';
      confidence = 0.5 + (upScore - downScore);
    } else if (downScore > upScore + 0.1) {
      direction = 'DOWN';
      confidence = 0.5 + (downScore - upScore);
    }
    
    confidence = Math.min(Math.max(confidence, 0), 0.95);
    
    // Build insight object
    const insight = {
      timestamp: Date.now(),
      direction,
      confidence,
      upScore,
      downScore,
      volatility: volatility.level,
      signals: signals.map(s => ({
        name: s.name,
        direction: s.direction,
        confidence: s.confidence,
        reasons: s.reasons || []
      })),
      currentPrice: state.getCurrentPrice(),
      recommendation: this.getRecommendation(direction, confidence, volatility.level)
    };
    
    // Store in history
    this.lastAnalysis = insight;
    this.analysisHistory.push(insight);
    if (this.analysisHistory.length > this.maxHistory) {
      this.analysisHistory.shift();
    }
    
    return insight;
  }
  
  /**
   * Get trading recommendation
   */
  getRecommendation(direction, confidence, volatility) {
    if (confidence < 0.55) {
      return { action: 'WAIT', reason: 'Low confidence' };
    }
    
    if (volatility === 'HIGH') {
      return { action: 'CAUTION', reason: 'High volatility - reduce size' };
    }
    
    if (confidence >= 0.70) {
      return { action: 'STRONG_SIGNAL', reason: `Strong ${direction} bias` };
    }
    
    if (confidence >= 0.60) {
      return { action: 'MODERATE_SIGNAL', reason: `Moderate ${direction} bias` };
    }
    
    return { action: 'WEAK_SIGNAL', reason: `Weak ${direction} bias` };
  }
  
  /**
   * Get insight for POLYBOT-MIND integration
   */
  getDirectionalBias() {
    const insight = this.generateInsight();
    
    return {
      direction: insight.direction,
      confidence: insight.confidence,
      recommendation: insight.recommendation,
      currentPrice: insight.currentPrice,
      volatility: insight.volatility
    };
  }
  
  /**
   * Print analysis to console
   */
  printAnalysis() {
    const insight = this.generateInsight();
    
    console.log(`\n${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bold}  POLYBOT-BTCMIND V1 - Directional Analysis${colors.reset}`);
    console.log(`${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}`);
    
    const dirColor = insight.direction === 'UP' ? colors.green : 
                     insight.direction === 'DOWN' ? colors.red : colors.yellow;
    
    console.log(`\n${colors.cyan}Current Price:${colors.reset} $${insight.currentPrice ? insight.currentPrice.toFixed(2) : 'N/A'}`);
    console.log(`${colors.cyan}Direction:${colors.reset} ${dirColor}${insight.direction}${colors.reset}`);
    console.log(`${colors.cyan}Confidence:${colors.reset} ${(insight.confidence * 100).toFixed(1)}%`);
    console.log(`${colors.cyan}Volatility:${colors.reset} ${insight.volatility}`);
    
    console.log(`\n${colors.yellow}Signal Breakdown:${colors.reset}`);
    for (const signal of insight.signals) {
      const sigColor = signal.direction === 'UP' ? colors.green : 
                       signal.direction === 'DOWN' ? colors.red : colors.dim;
      console.log(`  ${signal.name.padEnd(12)}: ${sigColor}${signal.direction.padEnd(7)}${colors.reset} (${(signal.confidence * 100).toFixed(0)}%)`);
      if (signal.reasons && signal.reasons.length > 0) {
        for (const reason of signal.reasons.slice(0, 2)) {
          console.log(`    ${colors.dim}${reason}${colors.reset}`);
        }
      }
    }
    
    console.log(`\n${colors.yellow}Recommendation:${colors.reset} ${insight.recommendation.action}`);
    console.log(`  ${colors.dim}${insight.recommendation.reason}${colors.reset}`);
    
    console.log('');
    
    return insight;
  }
}

// Export
const analyzer = new BTCMindAnalyzer();

module.exports = {
  BTCMindAnalyzer,
  TechnicalAnalysis,
  analyzer,
  getDirectionalBias: () => analyzer.getDirectionalBias(),
  generateInsight: () => analyzer.generateInsight(),
  printAnalysis: () => analyzer.printAnalysis()
};

// If run directly, show analysis
if (require.main === module) {
  console.log(`${colors.bold}${colors.magenta}╔═══════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bold}${colors.magenta}║         POLYBOT-BTCMIND V1 - BTC Market Analyzer              ║${colors.reset}`);
  console.log(`${colors.bold}${colors.magenta}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  console.log(`${colors.cyan}This module analyzes live BTC data from Module 1 to provide${colors.reset}`);
  console.log(`${colors.cyan}directional insights for POLYBOT-MIND trading decisions.${colors.reset}`);
  console.log('');
  console.log(`${colors.yellow}Data Sources:${colors.reset}`);
  console.log('  • Real-time BTC trades');
  console.log('  • Multi-timeframe candles (1m, 15m, 1h, 4h, 1d)');
  console.log('  • Orderbook depth (bids/asks)');
  console.log('');
  console.log(`${colors.yellow}Insights Provided:${colors.reset}`);
  console.log('  • Short-term momentum');
  console.log('  • 15m timeframe analysis (matches Polymarket)');
  console.log('  • Higher timeframe trend alignment');
  console.log('  • Orderbook imbalance');
  console.log('  • Buy/sell pressure from trades');
  console.log('  • Volatility assessment');
  console.log('');
  console.log(`${colors.yellow}Usage:${colors.reset}`);
  console.log(`  const { getDirectionalBias } = require('./polybot_btcmind_v1');`);
  console.log(`  const bias = getDirectionalBias();`);
  console.log(`  // { direction: 'UP', confidence: 0.72, ... }`);
  console.log('');
  
  // Try to get live data if available
  const trades = state.getRecentTrades(10);
  if (trades.length > 0) {
    console.log(`${colors.green}✓ Live data available - running analysis...${colors.reset}`);
    analyzer.printAnalysis();
  } else {
    console.log(`${colors.yellow}⚠ No live data available. Start Module 1 first:${colors.reset}`);
    console.log('  node src/index.js');
    console.log('');
  }
}

