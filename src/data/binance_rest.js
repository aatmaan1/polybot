/**
 * MODULE 1: Binance REST API backup
 * For OHLCV history and full snapshot on restart
 */

const axios = require('axios');
const state = require('./state');

const BASE_URL = 'https://api.binance.com/api/v3';

class BinanceREST {
  /**
   * Get OHLCV candles for a specific interval
   * @param {string} interval - Timeframe: '1m', '15m', '1h', '4h', '1d', '1w', '1M'
   * @param {number} limit - Number of candles to fetch
   */
  async getCandles(interval = '1m', limit = 100) {
    try {
      const response = await axios.get(`${BASE_URL}/klines`, {
        params: {
          symbol: 'BTCUSDT',
          interval,
          limit
        }
      });

      const candles = response.data.map(k => ({
        interval,
        openTime: k[0],
        closeTime: k[6],
        open: parseFloat(k[1]),
        high: parseFloat(k[2]),
        low: parseFloat(k[3]),
        close: parseFloat(k[4]),
        volume: parseFloat(k[5]),
        isClosed: true
      }));

      // Populate state with historical candles for this interval
      if (!state.candles[interval]) {
        state.candles[interval] = [];
      }

      candles.forEach(candle => {
        // Check if candle already exists
        const existingIndex = state.candles[interval].findIndex(
          c => c.openTime === candle.openTime
        );
        if (existingIndex >= 0) {
          state.candles[interval][existingIndex] = candle;
        } else {
          state.candles[interval].push(candle);
        }
      });

      // Keep only last maxCandles
      if (state.candles[interval].length > state.maxCandles) {
        state.candles[interval] = state.candles[interval].slice(-state.maxCandles);
      }

      return candles;
    } catch (error) {
      console.error(`[BinanceREST] Error fetching ${interval} candles:`, error.message);
      // Retry with alternative formats for certain intervals
      if (error.response?.status === 400) {
        let retryInterval = null;
        if (interval === '1d') {
          retryInterval = '1D'; // Try capital D
        } else if (interval === '1w') {
          retryInterval = '1W'; // Try capital W
        }
        // Note: '1M' is already the correct format for monthly, no retry needed
        
        if (retryInterval && retryInterval !== interval) {
          console.log(`[BinanceREST] Retrying ${interval} with ${retryInterval} format...`);
          try {
            const retryResponse = await axios.get(`${BASE_URL}/klines`, {
              params: {
                symbol: 'BTCUSDT',
                interval: retryInterval,
                limit
              }
            });
            
            const candles = retryResponse.data.map(k => ({
              interval: interval, // Keep original interval name
              openTime: k[0],
              closeTime: k[6],
              open: parseFloat(k[1]),
              high: parseFloat(k[2]),
              low: parseFloat(k[3]),
              close: parseFloat(k[4]),
              volume: parseFloat(k[5]),
              isClosed: true
            }));

            if (!state.candles[interval]) {
              state.candles[interval] = [];
            }

            candles.forEach(candle => {
              const existingIndex = state.candles[interval].findIndex(
                c => c.openTime === candle.openTime
              );
              if (existingIndex >= 0) {
                state.candles[interval][existingIndex] = candle;
              } else {
                state.candles[interval].push(candle);
              }
            });

            if (state.candles[interval].length > state.maxCandles) {
              state.candles[interval] = state.candles[interval].slice(-state.maxCandles);
            }

            return candles;
          } catch (retryError) {
            console.error(`[BinanceREST] Retry also failed:`, retryError.message);
          }
        }
      }
      throw error;
    }
  }

  /**
   * Get recent trades
   */
  async getRecentTrades(limit = 100) {
    try {
      const response = await axios.get(`${BASE_URL}/trades`, {
        params: {
          symbol: 'BTCUSDT',
          limit
        }
      });

      const trades = response.data.map(t => ({
        price: parseFloat(t.price),
        quantity: parseFloat(t.qty),
        time: t.time,
        isBuyerMaker: t.isBuyerMaker
      }));

      // Populate state with historical trades
      trades.forEach(trade => {
        state.trades.push(trade);
      });

      // Keep only last maxTrades
      if (state.trades.length > state.maxTrades) {
        state.trades = state.trades.slice(-state.maxTrades);
      }

      return trades;
    } catch (error) {
      console.error('[BinanceREST] Error fetching trades:', error.message);
      throw error;
    }
  }

  /**
   * Get orderbook snapshot
   */
  async getOrderbook(limit = 20) {
    try {
      const response = await axios.get(`${BASE_URL}/depth`, {
        params: {
          symbol: 'BTCUSDT',
          limit
        }
      });

      const depth = {
        bids: response.data.bids.map(([price, qty]) => [parseFloat(price), parseFloat(qty)]),
        asks: response.data.asks.map(([price, qty]) => [parseFloat(price), parseFloat(qty)]),
        lastUpdateId: response.data.lastUpdateId,
        timestamp: Date.now()
      };

      state.updateDepth(depth);
      return depth;
    } catch (error) {
      console.error('[BinanceREST] Error fetching orderbook:', error.message);
      throw error;
    }
  }

  /**
   * Cold start: fetch all initial data for all timeframes
   */
  async coldStart() {
    console.log('[BinanceREST] Cold start: fetching initial data for all timeframes...');
    try {
      // Fetch candles for all timeframes with individual error handling
      const results = await Promise.allSettled([
        this.getCandles('1m', 100),
        this.getCandles('15m', 100),
        this.getCandles('1h', 100),
        this.getCandles('4h', 100),
        this.getCandles('1d', 100),
        this.getCandles('1w', 100),
        this.getCandles('1M', 100),
        this.getRecentTrades(100),
        this.getOrderbook(20)
      ]);

      // Log results for each timeframe
      const timeframes = ['1m', '15m', '1h', '4h', '1d', '1w', '1M', 'trades', 'orderbook'];
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          console.log(`[BinanceREST] ✓ ${timeframes[index]} loaded successfully`);
        } else {
          console.error(`[BinanceREST] ✗ ${timeframes[index]} failed:`, result.reason?.message || result.reason);
        }
      });

      console.log('[BinanceREST] Cold start complete');
    } catch (error) {
      console.error('[BinanceREST] Cold start failed:', error.message);
      throw error;
    }
  }
}

module.exports = new BinanceREST();

