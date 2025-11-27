/**
 * MODULE 1: Binance WebSocket connector
 * Subscribes to: btc@trade, multiple kline intervals, btc@depth20@100ms
 */

const WebSocket = require('ws');
const state = require('./state');
const binanceREST = require('./binance_rest');

class BinanceWS {
  constructor() {
    this.ws = null;
    this.reconnectInterval = 5000;
    this.isConnected = false;
    this.subscriptions = {
      trades: 'btcusdt@trade',
      kline_1m: 'btcusdt@kline_1m',
      kline_15m: 'btcusdt@kline_15m',
      kline_1h: 'btcusdt@kline_1h',
      kline_4h: 'btcusdt@kline_4h',
      kline_1d: 'btcusdt@kline_1d',
      kline_1w: 'btcusdt@kline_1w',
      kline_1M: 'btcusdt@kline_1M',
      depth: 'btcusdt@depth20@100ms'
    };
    // Note: Binance WebSocket may not support real-time streams for longer timeframes
    // We'll use REST API polling for 1d, 1w, 1M candles as fallback
    this.restFallbackInterval = null;
  }

  /**
   * Connect to Binance WebSocket streams
   */
  connect() {
    const streams = Object.values(this.subscriptions).join('/');
    const wsUrl = `wss://stream.binance.com:9443/stream?streams=${streams}`;
    
    this.ws = new WebSocket(wsUrl);

    this.ws.on('open', () => {
      console.log('[BinanceWS] Connected');
      this.isConnected = true;
      
      // Start REST fallback for longer timeframes (poll periodically)
      // Since daily/weekly/monthly candles update infrequently, WebSocket may not stream them
      if (!this.restFallbackInterval) {
        this.restFallbackInterval = setInterval(async () => {
          try {
            await Promise.all([
              binanceREST.getCandles('1d', 100),
              binanceREST.getCandles('1w', 100),
              binanceREST.getCandles('1M', 100)
            ]);
          } catch (error) {
            console.error('[BinanceWS] Error fetching long-term candles via REST fallback:', error.message);
          }
        }, 10 * 60 * 1000); // Every 10 minutes
        
        // Fetch immediately
        Promise.all([
          binanceREST.getCandles('1d', 100),
          binanceREST.getCandles('1w', 100),
          binanceREST.getCandles('1M', 100)
        ]).catch(err => {
          console.error('[BinanceWS] Initial long-term candles fetch failed:', err.message);
        });
      }
    });

    this.ws.on('message', (data) => {
      try {
        const message = JSON.parse(data.toString());
        this.handleMessage(message);
      } catch (error) {
        console.error('[BinanceWS] Error parsing message:', error);
      }
    });

    this.ws.on('error', (error) => {
      console.error('[BinanceWS] WebSocket error:', error);
      this.isConnected = false;
    });

    this.ws.on('close', () => {
      console.log('[BinanceWS] Connection closed, reconnecting...');
      this.isConnected = false;
      setTimeout(() => this.connect(), this.reconnectInterval);
    });
  }

  /**
   * Handle incoming WebSocket messages
   */
  handleMessage(message) {
    if (!message.stream || !message.data) return;

    const stream = message.stream;
    const data = message.data;

    if (stream === this.subscriptions.trades) {
      // Trade stream
      state.addTrade(data);
    } else if (stream === this.subscriptions.kline_1m) {
      // 1-minute candles
      state.addCandle(data, '1m');
    } else if (stream === this.subscriptions.kline_15m) {
      // 15-minute candles
      state.addCandle(data, '15m');
    } else if (stream === this.subscriptions.kline_1h) {
      // 1-hour candles
      state.addCandle(data, '1h');
    } else if (stream === this.subscriptions.kline_4h) {
      // 4-hour candles
      state.addCandle(data, '4h');
    } else if (stream === this.subscriptions.kline_1d) {
      // 1-day candles
      state.addCandle(data, '1d');
    } else if (stream === this.subscriptions.kline_1w) {
      // Weekly candles
      state.addCandle(data, '1w');
    } else if (stream === this.subscriptions.kline_1M) {
      // Monthly candles
      state.addCandle(data, '1M');
    } else if (stream.includes('kline') && stream.includes('1d')) {
      // Fallback: handle if Binance uses different format
      state.addCandle(data, '1d');
    } else if (stream.includes('kline') && stream.includes('1w')) {
      state.addCandle(data, '1w');
    } else if (stream.includes('kline') && stream.includes('1M')) {
      state.addCandle(data, '1M');
    } else if (stream === this.subscriptions.depth) {
      // Depth stream (orderbook)
      state.updateDepth({
        bids: data.bids || [],
        asks: data.asks || [],
        lastUpdateId: data.lastUpdateId
      });
    } else {
      // Log unhandled streams for debugging
      if (stream.includes('kline')) {
        console.log(`[BinanceWS] Unhandled kline stream: ${stream}`);
      }
    }
  }

  /**
   * Disconnect
   */
  disconnect() {
    if (this.restFallbackInterval) {
      clearInterval(this.restFallbackInterval);
      this.restFallbackInterval = null;
    }
    if (this.ws) {
      this.ws.close();
      this.isConnected = false;
    }
  }

  /**
   * Get connection status
   */
  getStatus() {
    return {
      connected: this.isConnected,
      subscriptions: Object.keys(this.subscriptions)
    };
  }
}

module.exports = new BinanceWS();

