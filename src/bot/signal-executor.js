/**
 * SIGNAL EXECUTOR
 * 
 * Connects Module 2 (Analytics/Signals) to PolybotTrader
 * Receives trading signals and executes them automatically
 * 
 * Signal Format from Module 2:
 * {
 *   direction: 'UP' | 'DOWN',
 *   action: 'BUY' | 'SELL',
 *   confidence: 0.0 - 1.0,
 *   reason: string,
 *   size: number (optional),
 *   market: string (optional slug)
 * }
 */

const trader = require('./polybot-trader');
const logger = require('./logger');

class SignalExecutor {
  constructor() {
    this.initialized = false;
    this.executedSignals = [];
    this.config = {
      minConfidence: 0.6,          // Only execute signals with confidence >= 60%
      maxPositionSize: 20,          // Max tokens per position
      enableAutoTrade: true,        // Master switch for trading
      enableAutoRedeem: true,       // Auto-redeem when market ends
      logAllSignals: true           // Log all signals (even ignored ones)
    };
  }

  /**
   * Initialize the executor
   */
  async initialize() {
    if (this.initialized) return;
    
    await trader.initialize();
    this.initialized = true;
    console.log('[SignalExecutor] Initialized and ready to receive signals');
  }

  /**
   * Set the market to trade
   */
  async setMarket(timeframe = '15m', marketSlug = null) {
    return await trader.setMarket(timeframe, marketSlug);
  }

  /**
   * Process a signal from Module 2
   * @param {object} signal - Trading signal from analytics
   */
  async processSignal(signal) {
    if (!this.initialized) await this.initialize();

    const timestamp = new Date().toISOString();
    
    // Log signal
    if (this.config.logAllSignals) {
      console.log(`[SignalExecutor] Received signal:`, signal);
    }

    // Validate signal
    if (!signal.direction || !signal.action) {
      console.log('[SignalExecutor] Invalid signal - missing direction or action');
      return { executed: false, reason: 'invalid_signal' };
    }

    // Check confidence threshold
    const confidence = signal.confidence || 0;
    if (confidence < this.config.minConfidence) {
      console.log(`[SignalExecutor] Signal confidence (${confidence}) below threshold (${this.config.minConfidence})`);
      return { executed: false, reason: 'low_confidence', confidence };
    }

    // Check if trading is enabled
    if (!this.config.enableAutoTrade) {
      console.log('[SignalExecutor] Auto-trade disabled');
      return { executed: false, reason: 'trading_disabled' };
    }

    // Calculate position size based on confidence
    let size = signal.size || this.calculateSize(confidence);
    size = Math.min(size, this.config.maxPositionSize);

    // Execute the trade
    try {
      console.log(`[SignalExecutor] Executing: ${signal.action} ${size} ${signal.direction}`);
      
      const result = await trader.executeSignal(
        signal.direction,
        signal.action,
        size
      );

      // Record execution
      this.executedSignals.push({
        timestamp,
        signal,
        result,
        executed: true
      });

      console.log(`[SignalExecutor] ✅ Signal executed successfully`);
      
      // Log to file
      logger.trade(signal.action, signal.direction, size, result.price, {
        confidence,
        reason: signal.reason,
        orderId: result.orderId
      });

      return { executed: true, result };

    } catch (error) {
      console.error(`[SignalExecutor] ❌ Execution failed: ${error.message}`);
      
      this.executedSignals.push({
        timestamp,
        signal,
        error: error.message,
        executed: false
      });

      return { executed: false, reason: 'execution_error', error: error.message };
    }
  }

  /**
   * Calculate position size based on confidence
   */
  calculateSize(confidence) {
    // Base size: 5 tokens
    // Scale up to 10 tokens for high confidence signals
    const baseSize = 5;
    const maxBonus = 5;
    const bonus = Math.floor(maxBonus * confidence);
    return baseSize + bonus;
  }

  /**
   * Process multiple signals (batch)
   */
  async processSignals(signals) {
    const results = [];
    for (const signal of signals) {
      const result = await this.processSignal(signal);
      results.push(result);
      // Small delay between executions
      await new Promise(r => setTimeout(r, 2000));
    }
    return results;
  }

  /**
   * Start monitoring for market end and auto-redeem
   */
  async startAutoRedeem() {
    if (!this.config.enableAutoRedeem) {
      console.log('[SignalExecutor] Auto-redeem is disabled');
      return;
    }

    console.log('[SignalExecutor] Starting auto-redeem monitor...');
    
    const result = await trader.monitorAndRedeem();
    
    if (result.success) {
      console.log(`[SignalExecutor] ✅ Auto-redeemed: ${result.amount} ${result.winner} tokens`);
      logger.info('Auto-redemption successful', result);
    }

    return result;
  }

  /**
   * Get current status
   */
  async getStatus() {
    const traderStatus = await trader.getStatus();
    return {
      ...traderStatus,
      executedSignals: this.executedSignals.length,
      lastSignal: this.executedSignals[this.executedSignals.length - 1],
      config: this.config
    };
  }

  /**
   * Update configuration
   */
  updateConfig(newConfig) {
    this.config = { ...this.config, ...newConfig };
    console.log('[SignalExecutor] Config updated:', this.config);
  }

  /**
   * Get execution history
   */
  getHistory() {
    return this.executedSignals;
  }
}

// Export singleton
module.exports = new SignalExecutor();




