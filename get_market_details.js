/**
 * Get comprehensive details for the latest live 15-minute BTC market
 * Includes all critical parameters for market analysis
 */

const { findAllBTCMarkets, getMarketData } = require('./src/polymarket/market_monitor');
const { scrapePriceToBeat } = require('./src/polymarket/web_scraper');
const { getPriceToBeat: getPriceToBeatFromSource } = require('./src/polymarket/price_sources');
const { getChainlinkPriceWithFallback } = require('./src/polymarket/chainlink_price');
const axios = require('axios');

/**
 * Get live BTC price from Binance
 */
async function getLiveBTCPrice() {
  try {
    const response = await axios.get('https://api.binance.com/api/v3/ticker/price', {
      params: { symbol: 'BTCUSDT' },
      timeout: 5000
    });
    return {
      price: parseFloat(response.data.price),
      timestamp: Date.now(),
      source: 'Binance'
    };
  } catch (error) {
    console.error('[Price] Error fetching BTC price:', error.message);
    return null;
  }
}

/**
 * Get opening price for a 15-minute market (price to beat)
 * For 15m markets, we need the opening price of the specific 15-minute candle
 * The slug contains the exact timestamp we need
 */
async function getOpeningPrice(slug, startDate) {
  try {
    let targetTimestamp = null;
    
    // Extract timestamp from slug if it's a 15m market
    if (slug && slug.includes('btc-updown-15m-')) {
      const timestampStr = slug.split('btc-updown-15m-')[1];
      if (timestampStr) {
        targetTimestamp = parseInt(timestampStr);
      }
    }
    
    // Fallback to startDate if slug parsing fails
    if (!targetTimestamp && startDate) {
      targetTimestamp = Math.floor(new Date(startDate).getTime() / 1000);
    }
    
    if (!targetTimestamp) return null;
    
    // Get 15-minute candles from Binance
    // We need to get enough candles to cover the target time
    const response = await axios.get('https://api.binance.com/api/v3/klines', {
      params: {
        symbol: 'BTCUSDT',
        interval: '15m',
        limit: 500 // Get more candles to ensure we find the right one
      },
      timeout: 10000
    });
    
    // Find the exact candle that matches the market start time
    // Binance candles: [openTime, open, high, low, close, volume, ...]
    // openTime is in milliseconds, targetTimestamp is in seconds
    // Note: Binance candles align to UTC, so we need to match exactly
    
    // Sort candles by time (newest first typically, but ensure we check all)
    const sortedCandles = [...response.data].sort((a, b) => b[0] - a[0]);
    
    for (const candle of sortedCandles) {
      const candleOpenTime = Math.floor(candle[0] / 1000); // Convert to seconds
      
      // Exact match: candle open time should equal target timestamp
      if (candleOpenTime === targetTimestamp) {
        return {
          openPrice: parseFloat(candle[1]),
          openTime: new Date(candle[0]),
          closePrice: parseFloat(candle[4]),
          high: parseFloat(candle[2]),
          low: parseFloat(candle[3]),
          volume: parseFloat(candle[5]),
          candleOpenTimestamp: candleOpenTime,
          targetTimestamp: targetTimestamp,
          source: 'Binance'
        };
      }
    }
    
    // If exact match not found, try to find closest candle
    // But first check if market is in the future (candle doesn't exist yet)
    const now = Math.floor(Date.now() / 1000);
    if (targetTimestamp > now) {
      // Market hasn't started yet - get the most recent candle as reference
      if (sortedCandles.length > 0) {
        const latestCandle = sortedCandles[0];
        return {
          openPrice: parseFloat(latestCandle[1]), // Current price as proxy
          openTime: new Date(latestCandle[0]),
          closePrice: parseFloat(latestCandle[4]),
          high: parseFloat(latestCandle[2]),
          low: parseFloat(latestCandle[3]),
          volume: parseFloat(latestCandle[5]),
          candleOpenTimestamp: Math.floor(latestCandle[0] / 1000),
          targetTimestamp: targetTimestamp,
          note: 'Market starts in future - using current price as reference (actual opening price will be set at market start)',
          source: 'Binance'
        };
      }
    }
    
    // Try to find closest candle within reasonable range
    let closestCandle = null;
    let minDiff = Infinity;
    
    for (const candle of sortedCandles) {
      const candleOpenTime = Math.floor(candle[0] / 1000);
      const diff = Math.abs(candleOpenTime - targetTimestamp);
      
      if (diff < minDiff && diff < 900) { // Within 15 minutes
        minDiff = diff;
        closestCandle = candle;
      }
    }
    
    if (closestCandle) {
      return {
        openPrice: parseFloat(closestCandle[1]),
        openTime: new Date(closestCandle[0]),
        closePrice: parseFloat(closestCandle[4]),
        high: parseFloat(closestCandle[2]),
        low: parseFloat(closestCandle[3]),
        volume: parseFloat(closestCandle[5]),
        candleOpenTimestamp: Math.floor(closestCandle[0] / 1000),
        targetTimestamp: targetTimestamp,
        note: `Using closest candle (${minDiff}s difference)`,
        source: 'Binance'
      };
    }
    
    return null;
  } catch (error) {
    console.error('[Price] Error fetching opening price:', error.message);
    return null;
  }
}

/**
 * Format time remaining nicely
 */
function formatTimeRemaining(timeRemaining) {
  if (!timeRemaining) return 'N/A';
  if (timeRemaining.expired) return 'EXPIRED';
  return timeRemaining.formatted;
}

/**
 * Format date nicely
 */
function formatDate(dateString) {
  if (!dateString) return 'N/A';
  return new Date(dateString).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  }) + ' ET';
}

async function getMarketDetails() {
  console.log('🔍 Finding latest live 15-minute BTC market...\n');
  
  // Find all BTC markets
  const allMarkets = await findAllBTCMarkets();
  
  // Filter for live 15-minute markets
  const live15mMarkets = allMarkets.filter(market => {
    const slug = (market.slug || '').toLowerCase();
    const is15m = slug.includes('btc-updown-15m-');
    const endDate = market.end_date_iso || market.endDate;
    const isLive = endDate && new Date(endDate).getTime() > Date.now();
    return is15m && isLive;
  });
  
  // Sort by end date (soonest first = latest)
  // But prefer markets with more time remaining (at least 5 minutes)
  live15mMarkets.sort((a, b) => {
    const aEnd = new Date(a.end_date_iso || a.endDate || 0).getTime();
    const bEnd = new Date(b.end_date_iso || b.endDate || 0).getTime();
    const now = Date.now();
    const aRemaining = aEnd - now;
    const bRemaining = bEnd - now;
    
    // Prefer markets with more time remaining (but still sort by end time)
    // This ensures we get a market that's not about to expire
    return aEnd - bEnd;
  });
  
  // Find a market with at least 5 minutes remaining, or use the latest one
  let selectedMarket = live15mMarkets[0];
  for (const market of live15mMarkets) {
    const end = new Date(market.end_date_iso || market.endDate).getTime();
    const remaining = end - Date.now();
    if (remaining > 5 * 60 * 1000) { // At least 5 minutes
      selectedMarket = market;
      break;
    }
  }
  
  if (live15mMarkets.length === 0) {
    console.log('❌ No live 15-minute BTC markets found');
    return;
  }
  
  const latestMarket = selectedMarket;
  const endTime = new Date(latestMarket.end_date_iso || latestMarket.endDate).getTime();
  const timeRemaining = endTime - Date.now();
  const minsRemaining = Math.floor(timeRemaining / 60000);
  
  console.log(`✅ Found: ${latestMarket.question || latestMarket.title}`);
  console.log(`   Time Remaining: ${minsRemaining} minutes\n`);
  
  // Get comprehensive market data
  console.log('📊 Fetching comprehensive market data...\n');
  const marketData = await getMarketData(latestMarket);
  
  // Get live BTC price (Chainlink primary, Binance as additional info)
  console.log('💰 Fetching live BTC price...\n');
  const chainlinkPrice = await getChainlinkPriceWithFallback();
  const binancePrice = await getLiveBTCPrice();
  
  // Get opening price (price to beat for 15m markets)
  // Try scraping from website first (most accurate - uses Chainlink)
  console.log('📈 Fetching opening price (price to beat)...\n');
  let openingPrice = null;
  let webScrapedPrice = null;
  
  // Try scraping from Polymarket website (uses Chainlink price)
  if (marketData.slug && (marketData.slug.includes('btc-updown-15m-') || 
                          marketData.slug.includes('bitcoin-up-or-down') ||
                          marketData.slug.includes('btc-updown-4h-'))) {
    console.log('   [1/2] Trying to scrape from Polymarket website (Chainlink price)...');
    try {
      webScrapedPrice = await scrapePriceToBeat(marketData.slug);
      if (webScrapedPrice) {
        openingPrice = {
          openPrice: webScrapedPrice,
          openTime: new Date(marketData.startDate),
          source: 'Chainlink (scraped from Polymarket)',
          note: 'Price to beat from Polymarket website',
          method: 'web_scraping'
        };
        console.log(`   ✅ Found price to beat: $${openingPrice.openPrice.toLocaleString(undefined, { minimumFractionDigits: 2 })}`);
      } else {
        console.log('   ⚠️  Web scraping returned no price');
      }
    } catch (error) {
      console.log(`   ⚠️  Web scraping failed: ${error.message}`);
    }
  }
  
  // Fallback to direct API source (Chainlink proxy or Binance)
  if (!openingPrice || !openingPrice.openPrice) {
    console.log('   [2/2] Falling back to direct API source...');
    const market = {
      slug: marketData.slug,
      resolutionSource: marketData.resolutionSource || 'https://data.chain.link/streams/btc-usd',
      period: marketData.period || '15m',
      startDate: marketData.startDate
    };
    
    const apiPrice = await getPriceToBeatFromSource(market, webScrapedPrice);
    if (apiPrice && apiPrice.price) {
      openingPrice = {
        openPrice: apiPrice.price,
        openTime: new Date(marketData.startDate),
        source: apiPrice.source,
        note: apiPrice.note || 'Price from direct API',
        method: apiPrice.method || 'api_backup'
      };
      console.log(`   ✅ Found price to beat: $${openingPrice.openPrice.toLocaleString(undefined, { minimumFractionDigits: 2 })} (${apiPrice.source})`);
    } else {
      // Final fallback to Binance (legacy method)
      console.log('   [Final] Using Binance candle data...');
      openingPrice = await getOpeningPrice(marketData.slug, marketData.startDate);
    }
  }
  
  // Display all data
  console.log('\n' + '='.repeat(100));
  console.log('📋 COMPREHENSIVE MARKET DATA');
  console.log('='.repeat(100) + '\n');
  
  // 1. Market ID
  console.log('1️⃣  MARKET ID:');
  console.log(`   ${marketData.marketId}`);
  console.log(`   URL: https://polymarket.com/event/${marketData.slug}\n`);
  
  // 2. Price to Beat (Opening Price for 15m markets)
  console.log('2️⃣  PRICE TO BEAT (Opening Price):');
  if (openingPrice && openingPrice.openPrice) {
    const sourceLabel = openingPrice.source === 'Chainlink (scraped from Polymarket)' ? 'Chainlink' : 'Binance';
    console.log(`   Opening Price (${sourceLabel}): $${openingPrice.openPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    console.log(`   Market Start Time: ${openingPrice.openTime.toLocaleString('en-US', { timeZone: 'America/New_York' })} ET`);
    if (openingPrice.note) {
      console.log(`   Note: ${openingPrice.note}`);
    }
    if (openingPrice.source === 'Chainlink (scraped from Polymarket)') {
      console.log(`   ✅ Using Chainlink price from Polymarket website (exact match)`);
    } else {
      console.log(`   `);
      console.log(`   ⚠️  IMPORTANT: Market resolution uses Chainlink BTC/USD price feed`);
      console.log(`   (Not Binance BTC/USDT - prices may differ slightly)`);
    }
    console.log(`   `);
    console.log(`   Market Resolution Rule:`);
    console.log(`   - UP: If Chainlink closing price >= Chainlink opening price`);
    console.log(`   - DOWN: If Chainlink closing price < Chainlink opening price`);
    
    // Show current price vs opening price (using Chainlink)
    if (chainlinkPrice) {
      const diff = chainlinkPrice.price - openingPrice.openPrice;
      const diffPercent = (diff / openingPrice.openPrice) * 100;
      const direction = diff >= 0 ? 'UP' : 'DOWN';
      console.log(`   `);
      console.log(`   Current Price (Chainlink): $${chainlinkPrice.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
      console.log(`   vs Opening (Chainlink): ${diff >= 0 ? '+' : ''}$${diff.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${diffPercent >= 0 ? '+' : ''}${diffPercent.toFixed(2)}%)`);
      console.log(`   Currently: ${direction} ${Math.abs(diffPercent).toFixed(2)}%`);
      
      // Also show Binance comparison
      if (binancePrice) {
        const binanceDiff = binancePrice.price - openingPrice.openPrice;
        const binanceDiffPercent = (binanceDiff / openingPrice.openPrice) * 100;
        console.log(`   `);
        console.log(`   📊 Binance Reference: $${binancePrice.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${binanceDiffPercent >= 0 ? '+' : ''}${binanceDiffPercent.toFixed(2)}%)`);
      }
    } else if (binancePrice) {
      // Fallback to Binance if Chainlink unavailable
      const diff = binancePrice.price - openingPrice.openPrice;
      const diffPercent = (diff / openingPrice.openPrice) * 100;
      const direction = diff >= 0 ? 'UP' : 'DOWN';
      console.log(`   `);
      console.log(`   Current Price (Binance): $${binancePrice.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
      console.log(`   vs Opening: ${diff >= 0 ? '+' : ''}$${diff.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${diffPercent >= 0 ? '+' : ''}${diffPercent.toFixed(2)}%)`);
      console.log(`   Currently: ${direction} ${Math.abs(diffPercent).toFixed(2)}% (using Binance, actual resolution uses Chainlink)`);
    }
  } else if (marketData.strikePrice) {
    console.log(`   Strike Price: $${marketData.strikePrice.toLocaleString()}`);
  } else {
    console.log(`   ❌ Unable to fetch opening price`);
    console.log(`   Note: Market resolves UP if close >= open, DOWN otherwise`);
    console.log(`   Resolution source: Chainlink BTC/USD (not Binance)`);
  }
  console.log('');
  
  // 3. Time Frame
  console.log('3️⃣  TIME FRAME:');
  console.log(`   Start Time: ${formatDate(marketData.startDate)}`);
  console.log(`   End Time:   ${formatDate(marketData.endDate)}`);
  console.log(`   Period:     ${marketData.period || '15 minutes'}`);
  console.log(`   Duration:   ${marketData.timeRemaining ? formatTimeRemaining(marketData.timeRemaining) : 'N/A'}`);
  console.log('');
  
  // 4. Token IDs
  console.log('4️⃣  TOKEN IDs:');
  console.log(`   UP Token ID (Index):   ${marketData.upTokenId}`);
  console.log(`   DOWN Token ID (Index): ${marketData.downTokenId}`);
  if (marketData.tokenIds.clobTokenIds && marketData.tokenIds.clobTokenIds.length >= 2) {
    console.log(`   UP Token ID (CLOB):   ${marketData.tokenIds.clobTokenIds[0]}`);
    console.log(`   DOWN Token ID (CLOB): ${marketData.tokenIds.clobTokenIds[1]}`);
  }
  console.log('');
  
  // 5. Live Current Price
  console.log('5️⃣  LIVE CURRENT PRICE:');
  if (chainlinkPrice) {
    console.log(`   BTC/USD (Chainlink): $${chainlinkPrice.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    console.log(`   Source: ${chainlinkPrice.source}`);
    console.log(`   Timestamp: ${new Date(chainlinkPrice.timestamp).toLocaleString()}`);
    
    // Calculate price vs strike if strike exists
    if (marketData.strikePrice) {
      const diff = chainlinkPrice.price - marketData.strikePrice;
      const diffPercent = (diff / marketData.strikePrice) * 100;
      console.log(`   vs Strike: ${diff >= 0 ? '+' : ''}$${diff.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${diffPercent >= 0 ? '+' : ''}${diffPercent.toFixed(2)}%)`);
    }
  } else {
    console.log(`   ❌ Unable to fetch live price`);
  }
  console.log('');
  
  // 6. Live Odds
  console.log('6️⃣  LIVE ODDS:');
  if (marketData.odds.up !== null && marketData.odds.down !== null) {
    console.log(`   UP:   ${(marketData.odds.up * 100).toFixed(2)}%`);
    console.log(`   DOWN: ${(marketData.odds.down * 100).toFixed(2)}%`);
    
    // Calculate implied probability check
    const totalProb = marketData.odds.up + marketData.odds.down;
    if (Math.abs(totalProb - 1.0) > 0.01) {
      console.log(`   ⚠️  Note: Odds don't sum to 100% (${(totalProb * 100).toFixed(2)}%)`);
    }
  } else {
    console.log(`   ❌ Odds not available (orderbook may not exist yet or market has no liquidity)`);
    console.log(`   Note: This is common for markets that just started or have low volume`);
  }
  console.log('');
  
  // 7. Time for Market to Close
  console.log('7️⃣  TIME FOR MARKET TO CLOSE:');
  if (marketData.timeRemaining) {
    if (marketData.timeRemaining.expired) {
      console.log(`   ⏰ EXPIRED`);
    } else {
      console.log(`   ⏰ ${formatTimeRemaining(marketData.timeRemaining)}`);
      console.log(`   End Time: ${formatDate(marketData.endDate)}`);
      
      // Calculate percentage of time remaining
      const start = new Date(marketData.startDate).getTime();
      const end = new Date(marketData.endDate).getTime();
      const now = Date.now();
      const totalDuration = end - start;
      const elapsed = now - start;
      const remaining = end - now;
      const percentRemaining = (remaining / totalDuration) * 100;
      
      console.log(`   Progress: ${(100 - percentRemaining).toFixed(1)}% elapsed, ${percentRemaining.toFixed(1)}% remaining`);
    }
  } else {
    console.log(`   ❌ Unable to calculate`);
  }
  console.log('');
  
  // Additional Relevant Data
  console.log('📈 ADDITIONAL MARKET DATA:\n');
  
  // Best Bid/Ask
  console.log('💵 BEST BID/ASK:');
  if (marketData.bestBidAsk.up) {
    console.log(`   UP Token:`);
    console.log(`     Best Bid: ${marketData.bestBidAsk.up.bid} @ ${marketData.bestBidAsk.up.bidSize}`);
    console.log(`     Best Ask: ${marketData.bestBidAsk.up.ask} @ ${marketData.bestBidAsk.up.askSize}`);
    if (marketData.bestBidAsk.up.bid && marketData.bestBidAsk.up.ask) {
      const spread = marketData.bestBidAsk.up.ask - marketData.bestBidAsk.up.bid;
      console.log(`     Spread: ${spread.toFixed(4)} (${(spread * 100).toFixed(2)}%)`);
    }
  } else {
    console.log(`   UP: N/A`);
  }
  
  if (marketData.bestBidAsk.down) {
    console.log(`   DOWN Token:`);
    console.log(`     Best Bid: ${marketData.bestBidAsk.down.bid} @ ${marketData.bestBidAsk.down.bidSize}`);
    console.log(`     Best Ask: ${marketData.bestBidAsk.down.ask} @ ${marketData.bestBidAsk.down.askSize}`);
    if (marketData.bestBidAsk.down.bid && marketData.bestBidAsk.down.ask) {
      const spread = marketData.bestBidAsk.down.ask - marketData.bestBidAsk.down.bid;
      console.log(`     Spread: ${spread.toFixed(4)} (${(spread * 100).toFixed(2)}%)`);
    }
  } else {
    console.log(`   DOWN: N/A`);
  }
  console.log('');
  
  // Orderbook Status
  console.log('📚 ORDERBOOK STATUS:');
  if (marketData.orderbooks.up) {
    console.log(`   UP:   ${marketData.orderbooks.up.bids.length} bid levels, ${marketData.orderbooks.up.asks.length} ask levels`);
  } else {
    console.log(`   UP:   Not available (404 or no liquidity)`);
  }
  if (marketData.orderbooks.down) {
    console.log(`   DOWN: ${marketData.orderbooks.down.bids.length} bid levels, ${marketData.orderbooks.down.asks.length} ask levels`);
  } else {
    console.log(`   DOWN: Not available (404 or no liquidity)`);
  }
  console.log('');
  
  // Market Statistics
  console.log('📊 MARKET STATISTICS:');
  console.log(`   Liquidity: $${parseFloat(marketData.liquidity || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  console.log(`   Volume:    $${parseFloat(marketData.volume || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  console.log(`   Active:    ${marketData.active ? 'Yes' : 'No'}`);
  console.log(`   Last Updated: ${new Date(marketData.lastUpdated).toLocaleString()}`);
  console.log('');
  
  // Market Question/Description
  console.log('📝 MARKET DESCRIPTION:');
  console.log(`   ${marketData.question}`);
  console.log('');
  
  console.log('='.repeat(100));
  console.log('\n✅ All market data retrieved successfully!\n');
  
  // Summary for quick reference
  console.log('📋 QUICK SUMMARY:');
  console.log(`   Market: ${marketData.question}`);
  console.log(`   ID: ${marketData.marketId}`);
  console.log(`   Current Price: ${chainlinkPrice ? '$' + chainlinkPrice.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'N/A'}`);
  console.log(`   Odds UP: ${marketData.odds.up !== null ? (marketData.odds.up * 100).toFixed(2) + '%' : 'N/A'}`);
  console.log(`   Odds DOWN: ${marketData.odds.down !== null ? (marketData.odds.down * 100).toFixed(2) + '%' : 'N/A'}`);
  console.log(`   Time Remaining: ${formatTimeRemaining(marketData.timeRemaining)}`);
  console.log('');
}

getMarketDetails().catch(console.error);

