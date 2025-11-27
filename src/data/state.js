/**
 * MODULE 1: In-memory rolling window store
 * Keeps last X trades, Y candles per timeframe, Z depth updates
 */

class State {
  constructor() {
    this.trades = []; // Last X trades
    // Store candles by interval: 1m, 15m, 1h, 4h, 1d, 1w, 1M
    this.candles = {
      '1m': [],   // Last 100 1-minute candles
      '15m': [],  // Last 100 15-minute candles
      '1h': [],   // Last 100 1-hour candles
      '4h': [],   // Last 100 4-hour candles
      '1d': [],   // Last 100 1-day candles
      '1w': [],   // Last 100 weekly candles
      '1M': []    // Last 100 monthly candles
    };
    this.depth = null; // Last depth snapshot
    this.maxTrades = 1000;
    this.maxCandles = 100;
  }

  /**
   * Add a trade
   */
  addTrade(trade) {
    this.trades.push({
      price: parseFloat(trade.p),
      quantity: parseFloat(trade.q),
      time: trade.T || Date.now(),
      isBuyerMaker: trade.m
    });
    
    // Keep only last maxTrades
    if (this.trades.length > this.maxTrades) {
      this.trades.shift();
    }
  }

  /**
   * Add/update a candle for a specific interval
   * @param {object} candle - Binance kline data
   * @param {string} interval - Timeframe: '1m', '15m', '1h', '4h', '1d', '1w', '1M'
   */
  addCandle(candle, interval = '1m') {
    if (!this.candles[interval]) {
      this.candles[interval] = [];
    }

    const candleData = {
      interval,
      openTime: candle.k.t,
      closeTime: candle.k.T,
      open: parseFloat(candle.k.o),
      high: parseFloat(candle.k.h),
      low: parseFloat(candle.k.l),
      close: parseFloat(candle.k.c),
      volume: parseFloat(candle.k.v),
      isClosed: candle.k.x
    };

    const candles = this.candles[interval];
    
    // Update existing candle or add new one
    const existingIndex = candles.findIndex(c => c.openTime === candleData.openTime);
    if (existingIndex >= 0) {
      candles[existingIndex] = candleData;
    } else {
      candles.push(candleData);
      // Keep only last maxCandles
      if (candles.length > this.maxCandles) {
        candles.shift();
      }
    }
  }

  /**
   * Update depth snapshot
   */
  updateDepth(depth) {
    this.depth = {
      bids: depth.bids.map(([price, qty]) => [parseFloat(price), parseFloat(qty)]),
      asks: depth.asks.map(([price, qty]) => [parseFloat(price), parseFloat(qty)]),
      lastUpdateId: depth.lastUpdateId,
      timestamp: Date.now()
    };
  }

  /**
   * Get recent trades (last N)
   */
  getRecentTrades(n = 100) {
    return this.trades.slice(-n);
  }

  /**
   * Get recent candles for a specific interval (last N)
   * @param {string} interval - Timeframe: '1m', '15m', '1h', '4h', '1d', '1w', '1M'
   * @param {number} n - Number of candles to return
   */
  getRecentCandles(interval = '1m', n = 50) {
    if (!this.candles[interval]) {
      return [];
    }
    return this.candles[interval].slice(-n);
  }

  /**
   * Get all candles for a specific interval
   * @param {string} interval - Timeframe: '1m', '15m', '1h', '4h', '1d', '1w', '1M'
   */
  getCandles(interval = '1m') {
    return this.candles[interval] || [];
  }

  /**
   * Get candles for all timeframes
   */
  getAllCandles() {
    return {
      '1m': this.candles['1m'],
      '15m': this.candles['15m'],
      '1h': this.candles['1h'],
      '4h': this.candles['4h'],
      '1d': this.candles['1d'],
      '1w': this.candles['1w'],
      '1M': this.candles['1M']
    };
  }

  /**
   * Get current price (last trade)
   */
  getCurrentPrice() {
    return this.trades.length > 0 ? this.trades[this.trades.length - 1].price : null;
  }

  /**
   * Get orderbook snapshot
   */
  getOrderbook() {
    return this.depth;
  }
}

module.exports = new State();

