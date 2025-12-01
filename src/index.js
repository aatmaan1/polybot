/**
 * Main orchestrator - 5-second loop
 * 
 * 1. Read live BTC data from MODULE 1
 * 2. Compute model probability (MODULE 2)
 * 3. Read market odds from Polymarket (MODULE 3)
 * 4. Compute edge and signal (MODULE 2)
 * 5. Execute trade (MODULE 4)
 */

const binanceWS = require('./data/binance_ws');
const binanceREST = require('./data/binance_rest');
const state = require('./data/state');

const { predict } = require('./model/prediction');
const { processEdge } = require('./bot/strategy');

const gamma = require('./polymarket/gamma');
const clob = require('./polymarket/clob');

const executor = require('./bot/executor');
const logger = require('./bot/logger');
const risk = require('./bot/risk');

const { getInterval } = require('./utils/config');

class PolyBot {
  constructor() {
    this.running = false;
    this.intervalId = null;
    this.currentMarket = null;
  }

  /**
   * Initialize bot
   */
  async initialize() {
    logger.info('Initializing PolyBot...');

    try {
      // Initialize CLOB client
      await clob.initialize();

      // Cold start: fetch initial BTC data
      await binanceREST.coldStart();
      logger.info('Cold start complete');

      // Connect to Binance WebSocket
      binanceWS.connect();
      logger.info('Binance WebSocket connected');

      // Find current BTC-15m market
      this.currentMarket = await gamma.findCurrentBTC15mMarket();
      if (!this.currentMarket) {
        logger.warn('No BTC-15m market found');
      } else {
        logger.info('Found BTC-15m market', { market: this.currentMarket.question });
      }

      logger.info('Initialization complete');
    } catch (error) {
      logger.error('Initialization failed', { error: error.message });
      throw error;
    }
  }

  /**
   * Main loop - runs every 5 seconds
   */
  async runLoop() {
    if (!this.running) return;

    try {
      // 1. Read live BTC data from MODULE 1
      const currentPrice = state.getCurrentPrice();
      if (!currentPrice) {
        logger.warn('No BTC price data available');
        return;
      }

      // 2. Compute model probability (MODULE 2)
      // Get strike price from current market if available
      const strikePrice = this.currentMarket?.strikePrice || null;
      const prediction = predict(strikePrice);
      logger.prediction(prediction);

      // 3. Read market odds from Polymarket (MODULE 3)
      if (!this.currentMarket) {
        // Try to find market again
        this.currentMarket = await gamma.findCurrentBTC15mMarket();
        if (!this.currentMarket) {
          logger.warn('No market available, skipping iteration');
          return;
        }
      }

      const marketOdds = await clob.getMarketOdds(this.currentMarket.id, 0);
      if (marketOdds === null) {
        logger.warn('No market odds available');
        return;
      }

      // 4. Compute edge and signal (MODULE 2)
      const timeRemainingMs = this.currentMarket?.endDate 
        ? new Date(this.currentMarket.endDate).getTime() - Date.now()
        : null;
      const marketDurationMs = 15 * 60 * 1000; // 15 minutes default
      
      const signal = processEdge(prediction, marketOdds, {
        marketId: this.currentMarket.id,
        marketSlug: this.currentMarket.slug || null,
        marketTimeframe: '15m',
        currentPrice: prediction.currentPrice,
        strikePrice: this.currentMarket.strikePrice || null,
        timeRemainingMs,
        marketDurationMs,
        orderbookUp: null, // Would need to fetch orderbook
        orderbookDown: null
      });
      logger.edge(signal.edge);
      logger.signal(signal);

      // 5. Execute trade (MODULE 4) if signal is not HOLD
      if (signal.action !== 'HOLD') {
        await executor.execute(signal, this.currentMarket);
      }

      // Cancel stale orders periodically
      if (Math.random() < 0.1) { // 10% chance each iteration
        await executor.cancelStaleOrders();
      }

    } catch (error) {
      logger.error('Error in main loop', { error: error.message });
    }
  }

  /**
   * Start the bot
   */
  async start() {
    if (this.running) {
      logger.warn('Bot already running');
      return;
    }

    await this.initialize();

    this.running = true;
    const updateFrequency = getInterval('updateFrequency') || 5000;

    logger.info(`Starting main loop (${updateFrequency}ms interval)`);

    // Run immediately
    await this.runLoop();

    // Then run every updateFrequency ms
    this.intervalId = setInterval(() => {
      this.runLoop();
    }, updateFrequency);
  }

  /**
   * Stop the bot
   */
  stop() {
    if (!this.running) {
      return;
    }

    logger.info('Stopping bot...');
    this.running = false;

    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }

    binanceWS.disconnect();
    logger.info('Bot stopped');
  }
}

// Start bot if run directly
if (require.main === module) {
  const bot = new PolyBot();
  
  bot.start().catch(error => {
    console.error('Fatal error:', error);
    process.exit(1);
  });

  // Graceful shutdown
  process.on('SIGINT', () => {
    console.log('\nShutting down...');
    bot.stop();
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    console.log('\nShutting down...');
    bot.stop();
    process.exit(0);
  });
}

module.exports = PolyBot;

