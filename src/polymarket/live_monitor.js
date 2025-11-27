/**
 * Live Market Monitor
 * Continuously monitors BTC markets and updates data every 5 seconds
 */

const { findAllBTCMarkets, getMarketData, findMarketsByTimeframe } = require('./market_monitor');
const { scrapePriceToBeat } = require('./web_scraper');
const axios = require('axios');

const CLOB_API = 'https://clob.polymarket.com/book';

class LiveMarketMonitor {
  constructor(updateInterval = 5000, timeframe = null, specificMarket = null) {
    this.updateInterval = updateInterval; // 5 seconds
    this.timeframe = timeframe; // '15m', '1h', '4h', 'daily', 'weekly', 'monthly'
    this.specificMarket = specificMarket; // Pre-selected market to monitor
    this.isRunning = false;
    this.currentMarket = null;
    this.marketData = null;
    this.latestUpdate = null;
    this.updateCallbacks = [];
    this.errorCallbacks = [];
    
    // Static data cache (only fetched once per market)
    this.staticData = null; // Contains: marketId, tokenIds, startDate, endDate, openingPrice, slug, question
    
    // Market discovery cache
    this.marketCache = null;
    this.marketCacheTime = 0;
    this.marketCacheTTL = 60000; // Cache market discovery for 60 seconds
  }

  /**
   * Start monitoring
   */
  async start() {
    if (this.isRunning) {
      console.log('[LiveMonitor] Already running');
      return;
    }

    this.isRunning = true;
    console.log(`[LiveMonitor] Starting live monitoring (update every ${this.updateInterval / 1000}s)...`);
    
    // If specific market is provided, load it immediately
    if (this.specificMarket) {
      this.currentMarket = this.specificMarket;
      await this.loadStaticMarketData(this.specificMarket);
    } else if (this.timeframe) {
      // Find and load latest market for timeframe
      const markets = await findMarketsByTimeframe(this.timeframe);
      if (markets.length > 0) {
        this.currentMarket = markets[0];
        await this.loadStaticMarketData(markets[0]);
      }
    }

    // Start continuous monitoring loop (don't await - runs in background)
    this.monitorLoop().catch(error => {
      console.error('[LiveMonitor] Monitor loop error:', error);
      this.isRunning = false;
    });
  }

  /**
   * Stop monitoring
   */
  stop() {
    this.isRunning = false;
    console.log('[LiveMonitor] Stopped');
  }

  /**
   * Main monitoring loop
   */
  async monitorLoop() {
    while (this.isRunning) {
      const loopStartTime = Date.now();
      
      try {
        await this.updateMarket();
        
        // Notify callbacks
        this.notifyCallbacks();
      } catch (error) {
        console.error('[LiveMonitor] Error in monitoring loop:', error.message);
        this.notifyErrorCallbacks(error);
      }

      // Calculate how long the update took
      const updateDuration = Date.now() - loopStartTime;
      
      // Wait for next update, but ensure we wait at least the update interval
      // This ensures consistent 5-second intervals even if update takes longer
      const waitTime = Math.max(0, this.updateInterval - updateDuration);
      
      if (waitTime > 0) {
        await new Promise(resolve => setTimeout(resolve, waitTime));
      } else {
        // If update took longer than interval, log warning but continue immediately
        console.warn(`[LiveMonitor] Update took ${updateDuration}ms (longer than ${this.updateInterval}ms interval)`);
      }
    }
  }

  /**
   * Load static market data (only called when market changes)
   */
  async loadStaticMarketData(market) {
    const startTime = Date.now();
    
    try {
      // First, get market by slug to ensure we have actual token IDs
      // This is more reliable for extracting token IDs
      let actualTokenIds = null;
      if (market.slug) {
        const { getMarketBySlug } = require('./gamma');
        const marketWithTokenIds = await getMarketBySlug(market.slug);
        if (marketWithTokenIds && marketWithTokenIds.upTokenId && marketWithTokenIds.downTokenId) {
          actualTokenIds = {
            upTokenId: marketWithTokenIds.upTokenId,
            downTokenId: marketWithTokenIds.downTokenId,
            tokenIds: marketWithTokenIds.tokenIds
          };
        }
      }
      
      // Get comprehensive market data
      const marketData = await getMarketData(market);
      if (!marketData) {
        throw new Error('Failed to get market data');
      }
      
      // Override token IDs with actual ones if we got them from getMarketBySlug
      if (actualTokenIds) {
        marketData.upTokenId = actualTokenIds.upTokenId;
        marketData.downTokenId = actualTokenIds.downTokenId;
        if (actualTokenIds.tokenIds) {
          marketData.clobTokenIds = actualTokenIds.tokenIds;
        }
      }

      // Get price to beat (opening price) - only fetch once per market
      let openingPrice = null;
      
      if (marketData.slug && (marketData.slug.includes('btc-updown-15m-') || 
                              marketData.slug.includes('bitcoin-up-or-down') ||
                              marketData.slug.includes('btc-updown-4h-'))) {
        try {
          const webScrapedPrice = await scrapePriceToBeat(marketData.slug);
          if (webScrapedPrice) {
            openingPrice = {
              openPrice: webScrapedPrice,
              openTime: new Date(marketData.startDate),
              source: 'Chainlink (scraped from Polymarket)',
              method: 'web_scraping'
            };
          }
        } catch (error) {
          console.warn('[LiveMonitor] Failed to scrape opening price:', error.message);
        }
      }

      // Store static data (doesn't change during market lifetime)
      this.staticData = {
        marketId: marketData.marketId,
        question: marketData.question,
        slug: marketData.slug,
        period: marketData.period,
        startDate: marketData.startDate,
        endDate: marketData.endDate,
        tokenIds: marketData.tokenIds,
        upTokenId: marketData.upTokenId,
        downTokenId: marketData.downTokenId,
        openingPrice: openingPrice,
        resolutionSource: marketData.resolutionSource,
        loadTime: Date.now(),
        loadDuration: Date.now() - startTime
      };

      console.log(`[LiveMonitor] Static data loaded (${this.staticData.loadDuration}ms): ${marketData.question.substring(0, 50)}...`);
      console.log(`[LiveMonitor] Token IDs updated - UP: ${this.staticData.upTokenId}, DOWN: ${this.staticData.downTokenId}`);
      
    } catch (error) {
      console.error('[LiveMonitor] Error loading static data:', error.message);
      throw error;
    }
  }

  /**
   * Fetch and summarize orderbook data for a token
   * @param {string|number} tokenId - Token ID
   * @param {string} tokenType - 'UP' or 'DOWN'
   * @returns {Promise<object|null>} Orderbook summary
   */
  async fetchOrderbookSummary(tokenId, tokenType = 'UP') {
    try {
      if (!tokenId) {
        return null;
      }

      const response = await axios.get(CLOB_API, {
        params: { token_id: tokenId.toString() },
        timeout: 5000
      });

      if (!response.data || !response.data.bids || !response.data.asks) {
        return null;
      }

      // Parse bids and asks
      const bids = response.data.bids.map(b => ({
        price: parseFloat(b.price),
        size: parseFloat(b.size)
      })).sort((a, b) => b.price - a.price); // Sort descending (highest bid first)

      const asks = response.data.asks.map(a => ({
        price: parseFloat(a.price),
        size: parseFloat(a.size)
      })).sort((a, b) => a.price - b.price); // Sort ascending (lowest ask first)

      if (bids.length === 0 || asks.length === 0) {
        return null;
      }

      // Get best bid and ask
      const bestBid = bids[0];
      const bestAsk = asks[0];

      // Calculate mid price (odds)
      const midPrice = (bestBid.price + bestAsk.price) / 2;

      // Calculate spread
      const spread = bestAsk.price - bestBid.price;
      const spreadPercent = (spread / midPrice) * 100;

      // Calculate total liquidity (sum of top 5 levels)
      const top5Bids = bids.slice(0, 5);
      const top5Asks = asks.slice(0, 5);
      const bidLiquidity = top5Bids.reduce((sum, b) => sum + (b.price * b.size), 0);
      const askLiquidity = top5Asks.reduce((sum, a) => sum + (a.price * a.size), 0);
      const totalLiquidity = bidLiquidity + askLiquidity;

      return {
        tokenType,
        bestBid: {
          price: bestBid.price,
          size: bestBid.size,
          value: bestBid.price * bestBid.size
        },
        bestAsk: {
          price: bestAsk.price,
          size: bestAsk.size,
          value: bestAsk.price * bestAsk.size
        },
        midPrice,
        spread,
        spreadPercent,
        totalBids: bids.length,
        totalAsks: asks.length,
        top5BidLiquidity: bidLiquidity,
        top5AskLiquidity: askLiquidity,
        totalLiquidity,
        timestamp: response.data.timestamp,
        top5Bids: top5Bids.slice(0, 5),
        top5Asks: top5Asks.slice(0, 5)
      };
    } catch (error) {
      if (error.response && error.response.status === 404) {
        // No orderbook exists yet
        return null;
      }
      console.warn(`[LiveMonitor] Error fetching orderbook for ${tokenType}:`, error.message);
      return null;
    }
  }

  /**
   * Update dynamic market data (called every 5 seconds)
   */
  async updateDynamicData() {
    const startTime = Date.now();

    try {
      if (!this.currentMarket || !this.staticData) {
        console.warn('[LiveMonitor] No market or static data available');
        return;
      }

      // Check if market expired
      const now = Date.now();
      const endTime = new Date(this.staticData.endDate).getTime();
      if (endTime <= now) {
        console.log('[LiveMonitor] Market expired, will discover new market on next iteration');
        return;
      }

      // Fetch dynamic data in parallel (these change every 5 seconds)
      // PRIMARY METHOD: Use direct REST API with actual token IDs (most reliable)
      const upTokenId = this.staticData.upTokenId;
      const downTokenId = this.staticData.downTokenId;
      const marketSlug = this.staticData.slug;
      
      // Fetch orderbook summaries for both tokens in parallel
      const [oddsData, binancePrice, upOrderbookSummary, downOrderbookSummary] = await Promise.all([
        // PRIMARY: Fetch live odds using direct REST API with actual token IDs
        (async () => {
          try {
            if (upTokenId && downTokenId) {
              const { getLiveOddsFromTokenIds } = require('./odds');
              const liveOdds = await getLiveOddsFromTokenIds(upTokenId, downTokenId);
              
              if (liveOdds && liveOdds.odds && liveOdds.odds.up !== null) {
                // Log when odds change significantly
                const fetchTime = new Date().toLocaleTimeString();
                const changed = this.lastOdds && Math.abs(this.lastOdds - liveOdds.odds.up) > 0.001;
                if (!this.lastOdds || changed) {
                  const upPercent = (liveOdds.odds.up * 100).toFixed(2);
                  const bid = liveOdds.bestBidAsk?.up?.bid?.toFixed(4) || 'N/A';
                  const ask = liveOdds.bestBidAsk?.up?.ask?.toFixed(4) || 'N/A';
                  console.log(`[LiveMonitor] ${fetchTime} - Live odds from CLOB REST API: ${upPercent}% (Bid: ${bid}, Ask: ${ask})${changed ? ' ⚡ CHANGED' : ''}`);
                  this.lastOdds = liveOdds.odds.up;
                }
                
                // Get other market data (time remaining, etc.) using getMarketData
                const marketData = await getMarketData(this.currentMarket);
                
                // Return combined data with fresh odds from CLOB REST API
                return {
                  ...marketData,
                  odds: liveOdds.odds,
                  bestBidAsk: liveOdds.bestBidAsk,
                  orderbooks: liveOdds.orderbooks
                };
              }
            }
            
            // Fallback 1: Try website scraping
            console.warn('[LiveMonitor] CLOB REST API failed, trying website scraping...');
            const { scrapeLiveOdds } = require('./web_scraper');
            const scrapedOdds = await scrapeLiveOdds(marketSlug);
            
            if (scrapedOdds && scrapedOdds.bestBid !== null && scrapedOdds.bestAsk !== null) {
              const oddsUp = scrapedOdds.oddsUp;
              const oddsDown = scrapedOdds.oddsDown;
              const bestBid = scrapedOdds.bestBid;
              const bestAsk = scrapedOdds.bestAsk;
              
              const bestBidAskUp = {
                bid: bestBid,
                ask: bestAsk,
                bidSize: null,
                askSize: null
              };
              
              const bestBidAskDown = {
                bid: 1 - bestAsk,
                ask: 1 - bestBid,
                bidSize: null,
                askSize: null
              };
              
              const marketData = await getMarketData(this.currentMarket);
              return {
                ...marketData,
                odds: { up: oddsUp, down: oddsDown },
                bestBidAsk: { up: bestBidAskUp, down: bestBidAskDown }
              };
            }
            
            // Fallback 2: Try Gamma API
            console.warn('[LiveMonitor] Website scraping failed, falling back to Gamma API');
            const cacheBuster = Date.now();
            const gammaResponse = await axios.get('https://gamma-api.polymarket.com/markets', {
              params: { 
                slug: marketSlug,
                _t: cacheBuster,
                _r: Math.random()
              },
              timeout: 5000,
              headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
                'Expires': '0'
              }
            });
            
            if (gammaResponse.data && Array.isArray(gammaResponse.data) && gammaResponse.data.length > 0) {
              const freshMarket = gammaResponse.data[0];
              
              if (freshMarket.bestBid !== undefined && freshMarket.bestAsk !== undefined && 
                  freshMarket.bestBid !== null && freshMarket.bestAsk !== null) {
                const bestBid = parseFloat(freshMarket.bestBid);
                const bestAsk = parseFloat(freshMarket.bestAsk);
                const midPrice = (bestBid + bestAsk) / 2;
                
                const marketData = await getMarketData(freshMarket);
                return {
                  ...marketData,
                  odds: { up: midPrice, down: 1 - midPrice },
                  bestBidAsk: {
                    up: { bid: bestBid, ask: bestAsk, bidSize: null, askSize: null },
                    down: { bid: 1 - bestAsk, ask: 1 - bestBid, bidSize: null, askSize: null }
                  }
                };
              }
            }
            
            // Final fallback: use current market
            return await getMarketData(this.currentMarket);
          } catch (error) {
            console.warn('[LiveMonitor] Error fetching fresh odds:', error.message);
            // Fallback to using current market
            return await getMarketData(this.currentMarket);
          }
        })().catch(err => {
          console.warn('[LiveMonitor] Failed to get market data:', err.message);
          return null;
        }),
        axios.get('https://api.binance.com/api/v3/ticker/price', {
          params: { symbol: 'BTCUSDT' },
          timeout: 5000
        }).then(r => ({
          price: parseFloat(r.data.price),
          timestamp: Date.now(),
          source: 'Binance'
        })).catch(() => null),
        // Fetch orderbook summary for UP token
        this.fetchOrderbookSummary(upTokenId, 'UP'),
        // Fetch orderbook summary for DOWN token
        this.fetchOrderbookSummary(downTokenId, 'DOWN')
      ]);

      if (!oddsData) {
        console.warn('[LiveMonitor] Failed to get market data');
        return;
      }

      // Debug: Log orderbook summary status
      if (upOrderbookSummary || downOrderbookSummary) {
        const upOdds = upOrderbookSummary ? (upOrderbookSummary.midPrice * 100).toFixed(2) + '%' : 'N/A';
        const downOdds = downOrderbookSummary ? (downOrderbookSummary.midPrice * 100).toFixed(2) + '%' : 'N/A';
        console.log(`[LiveMonitor] Orderbook summaries: UP=${upOdds} (${upOrderbookSummary ? '✅' : '❌'}), DOWN=${downOdds} (${downOrderbookSummary ? '✅' : '❌'})`);
      } else {
        console.warn(`[LiveMonitor] ⚠️  No orderbook summaries available`);
        console.warn(`[LiveMonitor]    Token IDs: UP=${upTokenId ? upTokenId.substring(0, 20) + '...' : 'NULL'}, DOWN=${downTokenId ? downTokenId.substring(0, 20) + '...' : 'NULL'}`);
      }

      // Combine static + dynamic data
      this.marketData = {
        // Static data (from cache)
        ...this.staticData,
        
        // Dynamic data (updated every 5 seconds) - using fresh odds from CLOB REST API
        odds: oddsData.odds,
        bestBidAsk: oddsData.bestBidAsk,
        orderbooks: oddsData.orderbooks,
        binancePrice, // Primary current price from Binance
        timeRemaining: oddsData.timeRemaining,
        liquidity: oddsData.liquidity,
        volume: oddsData.volume,
        active: oddsData.active,
        
        // Orderbook summaries (from direct REST API calls)
        orderbookSummary: {
          up: upOrderbookSummary,
          down: downOrderbookSummary
        },
        
        // Metadata
        updateTime: Date.now(),
        updateDuration: Date.now() - startTime
      };
      
      // Debug: Verify orderbook summary is in marketData
      if (this.marketData.orderbookSummary) {
        const hasUp = !!this.marketData.orderbookSummary.up;
        const hasDown = !!this.marketData.orderbookSummary.down;
        if (hasUp || hasDown) {
          console.log(`[LiveMonitor] ✅ Orderbook summary stored in marketData - UP: ${hasUp}, DOWN: ${hasDown}`);
        }
      }

      this.latestUpdate = Date.now();

      // Log update (compact)
      const updateTime = new Date().toLocaleTimeString();
      const priceDisplay = binancePrice ? `$${binancePrice.price.toFixed(2)}` : 'N/A';
      const oddsDisplay = oddsData.odds.up !== null 
        ? `UP: ${(oddsData.odds.up * 100).toFixed(2)}%` 
        : 'N/A';
      const timeRemaining = oddsData.timeRemaining?.formatted || 'N/A';
      
      console.log(`[LiveMonitor] ${updateTime} | Price: ${priceDisplay} | ${oddsDisplay} | Remaining: ${timeRemaining}`);

    } catch (error) {
      console.error('[LiveMonitor] Error updating dynamic data:', error.message);
      // Don't throw - let the loop continue even if one update fails
      // This prevents the entire monitoring loop from stopping
      return;
    }
  }

  /**
   * Update market data
   */
  async updateMarket() {
    const now = Date.now();
    
    try {
      // Check if current market is still valid
      const marketExpired = !this.currentMarket || 
                           !this.staticData ||
                           !this.staticData.endDate || 
                           new Date(this.staticData.endDate).getTime() <= now;
      
      if (marketExpired) {
        // Market expired, discover new market
        console.log('[LiveMonitor] Market expired, discovering new market...');
        
        try {
          let latestMarket = null;
          
          // If specific market is set, use it
          if (this.specificMarket) {
            latestMarket = this.specificMarket;
          } else if (this.timeframe) {
            // Find markets for specific timeframe
            const markets = await findMarketsByTimeframe(this.timeframe);
            if (markets.length === 0) {
              console.warn(`[LiveMonitor] No live ${this.timeframe} BTC markets found`);
              return;
            }
            // Pick the latest one (soonest end date)
            latestMarket = markets[0];
          } else {
            // Default: find 15m markets
            const markets = await findMarketsByTimeframe('15m');
            if (markets.length === 0) {
              console.warn('[LiveMonitor] No live 15-minute BTC markets found');
              return;
            }
            latestMarket = markets[0];
          }

          // Check if market changed
          const marketChanged = !this.currentMarket || 
                              (this.currentMarket.conditionId || this.currentMarket.condition_id) !== 
                              (latestMarket.conditionId || latestMarket.condition_id);

          if (marketChanged) {
            console.log(`[LiveMonitor] New market detected: ${latestMarket.question}`);
            this.currentMarket = latestMarket;
            
            // Load static data for new market
            await this.loadStaticMarketData(latestMarket);
          }
        } catch (error) {
          console.error('[LiveMonitor] Error discovering market:', error.message);
          return;
        }
      }

      // Ensure we have static data
      if (!this.staticData) {
        if (this.currentMarket) {
          await this.loadStaticMarketData(this.currentMarket);
        } else {
          console.warn('[LiveMonitor] No market available');
          return;
        }
      }

      // Update dynamic data (every 5 seconds)
      await this.updateDynamicData();

    } catch (error) {
      console.error('[LiveMonitor] Error updating market:', error.message);
      // Don't throw - let the loop continue even if one update fails
      // This prevents the entire monitoring loop from stopping
      return;
    }
  }

  /**
   * Get current market data
   */
  getCurrentData() {
    return {
      market: this.currentMarket,
      data: this.marketData,
      lastUpdate: this.latestUpdate,
      isRunning: this.isRunning
    };
  }

  /**
   * Register callback for updates
   */
  onUpdate(callback) {
    this.updateCallbacks.push(callback);
  }

  /**
   * Register callback for errors
   */
  onError(callback) {
    this.errorCallbacks.push(callback);
  }

  /**
   * Notify update callbacks
   */
  notifyCallbacks() {
    if (this.marketData) {
      this.updateCallbacks.forEach(callback => {
        try {
          callback(this.marketData);
        } catch (error) {
          console.error('[LiveMonitor] Callback error:', error.message);
        }
      });
    }
  }

  /**
   * Notify error callbacks
   */
  notifyErrorCallbacks(error) {
    this.errorCallbacks.forEach(callback => {
      try {
        callback(error);
      } catch (err) {
        console.error('[LiveMonitor] Error callback error:', err.message);
      }
    });
  }
}

module.exports = LiveMarketMonitor;

