/**
 * MODULE 4: Logger
 * Writes readable logs of every decision + trade
 */

const { formatTime } = require('../utils/time');

class Logger {
  constructor() {
    this.logs = [];
    this.maxLogs = 1000;
  }

  /**
   * Log a message
   */
  log(level, message, data = {}) {
    const logEntry = {
      timestamp: Date.now(),
      time: formatTime(Date.now()),
      level,
      message,
      data
    };

    this.logs.push(logEntry);

    // Keep only last maxLogs
    if (this.logs.length > this.maxLogs) {
      this.logs.shift();
    }

    // Console output
    const prefix = `[${logEntry.time}] [${level}]`;
    console.log(`${prefix} ${message}`, Object.keys(data).length > 0 ? data : '');
  }

  /**
   * Log info
   */
  info(message, data) {
    this.log('INFO', message, data);
  }

  /**
   * Log warning
   */
  warn(message, data) {
    this.log('WARN', message, data);
  }

  /**
   * Log error
   */
  error(message, data) {
    this.log('ERROR', message, data);
  }

  /**
   * Log trading signal
   */
  signal(signal) {
    this.log('SIGNAL', `Trading signal: ${signal.action}`, signal);
  }

  /**
   * Log trade execution
   */
  trade(trade) {
    this.log('TRADE', `Trade executed: ${trade.side} ${trade.size} @ ${trade.price}`, trade);
  }

  /**
   * Log model prediction
   */
  prediction(prediction) {
    this.log('PREDICTION', `Model prediction: UP=${(prediction.p_up * 100).toFixed(1)}%`, prediction);
  }

  /**
   * Log edge calculation
   */
  edge(edge) {
    this.log('EDGE', `Edge calculated: ${edge.action}`, edge);
  }

  /**
   * Get recent logs
   */
  getRecentLogs(n = 100) {
    return this.logs.slice(-n);
  }

  /**
   * Get logs by level
   */
  getLogsByLevel(level) {
    return this.logs.filter(log => log.level === level);
  }
}

module.exports = new Logger();

