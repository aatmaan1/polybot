/**
 * MODULE 2: Recommendation Logger
 * Logs all recommendations and their P&L performance for analysis
 * Creates structured data files for ML model training and algorithm improvement
 */

const fs = require('fs');
const path = require('path');

class RecommendationLogger {
  constructor() {
    this.logDir = path.join(__dirname, '../../logs/recommendations');
    this.ensureLogDirectory();
    
    // Daily log file
    this.dailyLogFile = this.getDailyLogFile();
    this.csvFile = this.getDailyCSVFile();
    
    // Initialize CSV headers if file doesn't exist
    this.initializeCSV();
  }

  ensureLogDirectory() {
    if (!fs.existsSync(this.logDir)) {
      fs.mkdirSync(this.logDir, { recursive: true });
    }
  }

  getDailyLogFile() {
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    return path.join(this.logDir, `recommendations_${today}.jsonl`);
  }

  getDailyCSVFile() {
    const today = new Date().toISOString().split('T')[0];
    return path.join(this.logDir, `recommendations_${today}.csv`);
  }

  initializeCSV() {
    if (!fs.existsSync(this.csvFile)) {
      const headers = [
        'timestamp',
        'market_id',
        'market_slug',
        'market_timeframe',
        'recommendation_id',
        'direction',
        'entry_timestamp',
        'entry_odds',
        'entry_price_btc',
        'strike_price',
        'time_remaining_ms',
        'market_duration_ms',
        'exit_timestamp',
        'exit_odds',
        'exit_reason',
        'final_pnl',
        'final_pnl_percent',
        'max_pnl',
        'max_pnl_percent',
        'min_pnl',
        'min_pnl_percent',
        'hold_duration_seconds',
        'entry_reason',
        'model_pUp',
        'market_pmUp',
        'fair_value_up',
        'mispricing_up',
        'mispricing_down',
        'edge_up',
        'edge_down',
        'market_certainty',
        'orderbook_consolidation',
        'volatility',
        'price_position_factor',
        'time_factor',
        'consolidation_factor',
        'trading_mode',
        'status'
      ].join(',');
      
      fs.appendFileSync(this.csvFile, headers + '\n');
    }
  }

  /**
   * Log a recommendation entry
   * @param {object} recommendation - Recommendation object
   * @param {object} performance - Performance record
   * @param {object} context - Market and analysis context
   * @param {string} context.tradingMode - Trading mode: 'PAPER' or 'REAL' (optional, will auto-detect if not provided)
   */
  logRecommendation(recommendation, performance, context = {}) {
    // Auto-detect trading mode if not provided
    let tradingMode = context.tradingMode;
    if (!tradingMode) {
      const { isTradingEnabled } = require('../utils/config');
      tradingMode = isTradingEnabled() ? 'REAL' : 'PAPER';
    }
    
    const logEntry = {
      timestamp: new Date().toISOString(),
      recommendation: {
        id: recommendation.id,
        marketId: recommendation.marketId,
        direction: recommendation.direction,
        entryTimestamp: new Date(recommendation.timestamp).toISOString(),
        entryPrice: recommendation.entryPrice,
        reason: recommendation.reason,
        status: recommendation.status
      },
      performance: {
        entryOdds: performance.entryOdds,
        currentOdds: performance.currentOdds,
        betSizeUSD: performance.betSizeUSD,
        positionSize: performance.positionSize,
        pnl: performance.pnl,
        pnlPercent: performance.pnlPercent,
        status: performance.status,
        exitTimestamp: performance.exitTimestamp ? new Date(performance.exitTimestamp).toISOString() : null,
        exitOdds: performance.exitOdds || null,
        exitReason: performance.exitReason || null,
        finalPnL: performance.finalPnL || performance.pnl,
        finalPnLPercent: performance.finalPnLPercent || performance.pnlPercent,
        maxPnL: performance.maxPnL !== undefined ? performance.maxPnL : performance.pnl,
        maxPnLPercent: performance.maxPnLPercent !== undefined ? performance.maxPnLPercent : performance.pnlPercent,
        minPnL: performance.minPnL !== undefined ? performance.minPnL : performance.pnl,
        minPnLPercent: performance.minPnLPercent !== undefined ? performance.minPnLPercent : performance.pnlPercent
      },
      context: {
        marketId: context.marketId || recommendation.marketId,
        marketSlug: context.marketSlug || null,
        marketTimeframe: context.marketTimeframe || null,
        currentPriceBTC: context.currentPrice || null,
        strikePrice: context.strikePrice || null,
        timeRemainingMs: context.timeRemainingMs || null,
        marketDurationMs: context.marketDurationMs || null,
        modelPUp: context.modelPUp || null,
        marketPmUp: context.marketPmUp || null,
        fairValueUp: context.fairValueUp || null,
        mispricingUp: context.mispricingUp || null,
        mispricingDown: context.mispricingDown || null,
        edgeUp: context.edgeUp || null,
        edgeDown: context.edgeDown || null,
        marketCertainty: context.marketCertainty || null,
        orderbookConsolidation: context.orderbookConsolidation || null,
        volatility: context.volatility || null,
        pricePositionFactor: context.pricePositionFactor || null,
        timeFactor: context.timeFactor || null,
        consolidationFactor: context.consolidationFactor || null,
        tradingMode: tradingMode
      }
    };

    // Write JSONL (JSON Lines) format - one JSON object per line
    const jsonLine = JSON.stringify(logEntry) + '\n';
    fs.appendFileSync(this.dailyLogFile, jsonLine);

    // Write CSV row
    this.writeCSVRow(logEntry);

    return logEntry;
  }

  /**
   * Write a CSV row
   * @param {object} logEntry - Log entry object
   */
  writeCSVRow(logEntry) {
    const rec = logEntry.recommendation;
    const perf = logEntry.performance;
    const ctx = logEntry.context;

    // Calculate hold duration
    const entryTime = new Date(rec.entryTimestamp).getTime();
    const exitTime = perf.exitTimestamp ? new Date(perf.exitTimestamp).getTime() : Date.now();
    const holdDurationSeconds = Math.floor((exitTime - entryTime) / 1000);

    // Get max/min P&L from performance record
    const maxPnL = perf.maxPnL !== undefined ? perf.maxPnL : perf.pnl;
    const maxPnLPercent = perf.maxPnLPercent !== undefined ? perf.maxPnLPercent : perf.pnlPercent;
    const minPnL = perf.minPnL !== undefined ? perf.minPnL : perf.pnl;
    const minPnLPercent = perf.minPnLPercent !== undefined ? perf.minPnLPercent : perf.pnlPercent;

    const row = [
      logEntry.timestamp,
      ctx.marketId || '',
      ctx.marketSlug || '',
      ctx.marketTimeframe || '',
      rec.id,
      rec.direction,
      rec.entryTimestamp,
      perf.entryOdds,
      rec.entryPrice,
      ctx.strikePrice || '',
      ctx.timeRemainingMs || '',
      ctx.marketDurationMs || '',
      perf.exitTimestamp || '',
      perf.exitOdds || '',
      perf.exitReason || '',
      perf.finalPnL,
      perf.finalPnLPercent,
      maxPnL,
      maxPnLPercent,
      minPnL,
      minPnLPercent,
      holdDurationSeconds,
      rec.reason || '',
      ctx.modelPUp || '',
      ctx.marketPmUp || '',
      ctx.fairValueUp || '',
      ctx.mispricingUp || '',
      ctx.mispricingDown || '',
      ctx.edgeUp || '',
      ctx.edgeDown || '',
      ctx.marketCertainty || '',
      ctx.orderbookConsolidation || '',
      ctx.volatility || '',
      ctx.pricePositionFactor || '',
      ctx.timeFactor || '',
      ctx.consolidationFactor || '',
      ctx.tradingMode || 'PAPER',
      perf.status
    ].map(val => {
      // Escape CSV values
      if (val === null || val === undefined) return '';
      const str = String(val);
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    }).join(',');

    fs.appendFileSync(this.csvFile, row + '\n');
  }

  /**
   * Update performance for an existing recommendation
   * @param {number} recommendationId - Recommendation ID
   * @param {object} performance - Updated performance record
   * @param {object} context - Updated context
   */
  updatePerformance(recommendationId, performance, context = {}) {
    // Auto-detect trading mode if not provided
    let tradingMode = context.tradingMode;
    if (!tradingMode) {
      const { isTradingEnabled } = require('../utils/config');
      tradingMode = isTradingEnabled() ? 'REAL' : 'PAPER';
    }
    
    // For updates, we log a new entry with updated performance
    // This creates a time series of performance updates
    const logEntry = {
      timestamp: new Date().toISOString(),
      recommendation: {
        id: recommendationId,
        marketId: context.marketId || null,
        direction: performance.direction || null,
        entryTimestamp: performance.entryTimestamp ? new Date(performance.entryTimestamp).toISOString() : null,
        entryPrice: performance.entryPrice || null,
        reason: null,
        status: performance.status || 'ACTIVE'
      },
      performance: {
        entryOdds: performance.entryOdds,
        currentOdds: performance.currentOdds,
        betSizeUSD: performance.betSizeUSD,
        positionSize: performance.positionSize,
        pnl: performance.pnl,
        pnlPercent: performance.pnlPercent,
        status: performance.status,
        exitTimestamp: performance.exitTimestamp ? new Date(performance.exitTimestamp).toISOString() : null,
        exitOdds: performance.exitOdds || null,
        exitReason: performance.exitReason || null,
        finalPnL: performance.finalPnL || performance.pnl,
        finalPnLPercent: performance.finalPnLPercent || performance.pnlPercent,
        maxPnL: performance.maxPnL !== undefined ? performance.maxPnL : performance.pnl,
        maxPnLPercent: performance.maxPnLPercent !== undefined ? performance.maxPnLPercent : performance.pnlPercent,
        minPnL: performance.minPnL !== undefined ? performance.minPnL : performance.pnl,
        minPnLPercent: performance.minPnLPercent !== undefined ? performance.minPnLPercent : performance.pnlPercent
      },
      context: {
        ...context,
        tradingMode: tradingMode
      },
      update: true // Mark as update
    };

    // Only log updates periodically (every 30 seconds) to avoid too many entries
    // Or log final exit
    if (performance.status === 'EXITED' || performance.status === 'EXPIRED') {
      const jsonLine = JSON.stringify(logEntry) + '\n';
      fs.appendFileSync(this.dailyLogFile, jsonLine);
      this.writeCSVRow(logEntry);
    }
  }

  /**
   * Get all recommendations for analysis
   * @param {string} startDate - Start date (YYYY-MM-DD)
   * @param {string} endDate - End date (YYYY-MM-DD)
   * @returns {Array} Array of log entries
   */
  getAllRecommendations(startDate = null, endDate = null) {
    const files = fs.readdirSync(this.logDir)
      .filter(f => f.startsWith('recommendations_') && f.endsWith('.jsonl'))
      .sort();

    const allEntries = [];
    
    for (const file of files) {
      const fileDate = file.replace('recommendations_', '').replace('.jsonl', '');
      
      if (startDate && fileDate < startDate) continue;
      if (endDate && fileDate > endDate) continue;
      
      const filePath = path.join(this.logDir, file);
      const content = fs.readFileSync(filePath, 'utf-8');
      const lines = content.trim().split('\n').filter(l => l.trim());
      
      for (const line of lines) {
        try {
          const entry = JSON.parse(line);
          // Only include non-update entries (actual recommendations)
          if (!entry.update) {
            allEntries.push(entry);
          }
        } catch (e) {
          console.error(`Error parsing log entry: ${e.message}`);
        }
      }
    }
    
    return allEntries;
  }

  /**
   * Get summary statistics
   * @param {string} startDate - Start date (YYYY-MM-DD)
   * @param {string} endDate - End date (YYYY-MM-DD)
   * @returns {object} Summary statistics
   */
  getSummary(startDate = null, endDate = null) {
    const entries = this.getAllRecommendations(startDate, endDate);
    
    const exited = entries.filter(e => e.performance.status === 'EXITED' || e.performance.status === 'EXPIRED');
    const totalPnL = exited.reduce((sum, e) => sum + (e.performance.finalPnL || 0), 0);
    const winning = exited.filter(e => (e.performance.finalPnL || 0) > 0).length;
    const losing = exited.filter(e => (e.performance.finalPnL || 0) < 0).length;
    
    const avgPnL = exited.length > 0 ? totalPnL / exited.length : 0;
    const winRate = exited.length > 0 ? (winning / exited.length) * 100 : 0;
    
    const byDirection = {
      UP: exited.filter(e => e.recommendation.direction === 'UP'),
      DOWN: exited.filter(e => e.recommendation.direction === 'DOWN')
    };
    
    // Group by trading mode
    const byTradingMode = {
      PAPER: exited.filter(e => (e.context?.tradingMode || 'PAPER') === 'PAPER'),
      REAL: exited.filter(e => (e.context?.tradingMode || 'PAPER') === 'REAL')
    };
    
    return {
      totalRecommendations: entries.length,
      exitedRecommendations: exited.length,
      totalPnL,
      avgPnL,
      winRate,
      winningTrades: winning,
      losingTrades: losing,
      byDirection: {
        UP: {
          count: byDirection.UP.length,
          totalPnL: byDirection.UP.reduce((sum, e) => sum + (e.performance.finalPnL || 0), 0),
          winRate: byDirection.UP.length > 0 ? (byDirection.UP.filter(e => (e.performance.finalPnL || 0) > 0).length / byDirection.UP.length) * 100 : 0
        },
        DOWN: {
          count: byDirection.DOWN.length,
          totalPnL: byDirection.DOWN.reduce((sum, e) => sum + (e.performance.finalPnL || 0), 0),
          winRate: byDirection.DOWN.length > 0 ? (byDirection.DOWN.filter(e => (e.performance.finalPnL || 0) > 0).length / byDirection.DOWN.length) * 100 : 0
        }
      },
      byTradingMode: {
        PAPER: {
          count: byTradingMode.PAPER.length,
          totalPnL: byTradingMode.PAPER.reduce((sum, e) => sum + (e.performance.finalPnL || 0), 0),
          avgPnL: byTradingMode.PAPER.length > 0 ? byTradingMode.PAPER.reduce((sum, e) => sum + (e.performance.finalPnL || 0), 0) / byTradingMode.PAPER.length : 0,
          winRate: byTradingMode.PAPER.length > 0 ? (byTradingMode.PAPER.filter(e => (e.performance.finalPnL || 0) > 0).length / byTradingMode.PAPER.length) * 100 : 0,
          winningTrades: byTradingMode.PAPER.filter(e => (e.performance.finalPnL || 0) > 0).length,
          losingTrades: byTradingMode.PAPER.filter(e => (e.performance.finalPnL || 0) < 0).length
        },
        REAL: {
          count: byTradingMode.REAL.length,
          totalPnL: byTradingMode.REAL.reduce((sum, e) => sum + (e.performance.finalPnL || 0), 0),
          avgPnL: byTradingMode.REAL.length > 0 ? byTradingMode.REAL.reduce((sum, e) => sum + (e.performance.finalPnL || 0), 0) / byTradingMode.REAL.length : 0,
          winRate: byTradingMode.REAL.length > 0 ? (byTradingMode.REAL.filter(e => (e.performance.finalPnL || 0) > 0).length / byTradingMode.REAL.length) * 100 : 0,
          winningTrades: byTradingMode.REAL.filter(e => (e.performance.finalPnL || 0) > 0).length,
          losingTrades: byTradingMode.REAL.filter(e => (e.performance.finalPnL || 0) < 0).length
        }
      }
    };
  }

  /**
   * Export all recommendations to a single CSV file
   * @param {string} startDate - Start date (YYYY-MM-DD)
   * @param {string} endDate - End date (YYYY-MM-DD)
   * @param {string} outputPath - Optional custom output path
   * @returns {string|null} Path to exported file or null
   */
  exportToCSV(startDate = null, endDate = null, outputPath = null) {
    // Use the export script functionality
    try {
      const exportScript = require('../../scripts/export_recommendations');
      return exportScript.exportRecommendations(startDate, endDate, outputPath);
    } catch (error) {
      console.error('Error exporting CSV:', error.message);
      return null;
    }
  }
}

// Create singleton instance
const recommendationLogger = new RecommendationLogger();

module.exports = recommendationLogger;

