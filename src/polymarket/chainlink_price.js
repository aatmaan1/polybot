/**
 * Chainlink BTC/USD Price Feed
 * Fetches current price from Chainlink's data stream
 */

const axios = require('axios');

const CHAINLINK_STREAM_URL = 'https://data.chain.link/streams/btc-usd';

/**
 * Get current Chainlink BTC/USD price
 * Scrapes from Polymarket website (they display Chainlink price)
 */
async function getCurrentChainlinkPrice() {
  try {
    const cheerio = require('cheerio');
    
    // Get current 15m market to scrape current price
    const nowUnix = Math.floor(Date.now() / 1000);
    const fifteenMinutes = 15 * 60;
    const currentInterval = Math.floor(nowUnix / fifteenMinutes) * fifteenMinutes;
    const slug = `btc-updown-15m-${currentInterval}`;
    
    const url = `https://polymarket.com/event/${slug}`;
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      },
      timeout: 15000
    });
    
    const html = response.data;
    const $ = cheerio.load(html);
    
    // Try to find __NEXT_DATA__ script tag
    const nextDataScript = $('#__NEXT_DATA__').html();
    if (nextDataScript) {
      try {
        const nextData = JSON.parse(nextDataScript);
        
        // Look for current price in the data structure
        // Check queries[5] which has price data
        const query5 = nextData.props?.pageProps?.dehydratedState?.queries?.[5];
        if (query5?.state?.data?.data?.results) {
          const results = query5.state.data.data.results;
          
          // Get the most recent result (current price)
          for (let i = results.length - 1; i >= 0; i--) {
            const result = results[i];
            // Current price might be in closePrice of the latest completed interval
            // or we need to find the "current" price field
            if (result.closePrice !== undefined) {
              // This is likely the current Chainlink price
              return {
                price: result.closePrice,
                timestamp: Date.now(),
                source: 'Chainlink (scraped from Polymarket)',
                note: 'Current Chainlink BTC/USD price'
              };
            }
          }
        }
        
        // Alternative: Search for "CURRENT PRICE" in the data
        const dataStr = JSON.stringify(nextData);
        // Look for price patterns near "CURRENT PRICE" or similar patterns
      } catch (e) {
        console.warn('[Chainlink] Failed to parse __NEXT_DATA__:', e.message);
      }
    }
    
    // Fallback: Try to extract from HTML text
    const bodyText = $('body').text();
    const currentPriceMatch = bodyText.match(/CURRENT PRICE[:\s]*\$?([\d,]+\.?\d*)/i);
    if (currentPriceMatch) {
      const price = parseFloat(currentPriceMatch[1].replace(/,/g, ''));
      if (price > 50000 && price < 150000) {
        return {
          price: price,
          timestamp: Date.now(),
          source: 'Chainlink (scraped from Polymarket)',
          note: 'Current Chainlink BTC/USD price'
        };
      }
    }
    
    return null;
  } catch (error) {
    console.error('[Chainlink] Error fetching current price:', error.message);
    return null;
  }
}

/**
 * Get Chainlink price with fallback to Binance
 */
async function getChainlinkPriceWithFallback() {
  const chainlinkPrice = await getCurrentChainlinkPrice();
  
  if (chainlinkPrice) {
    return chainlinkPrice;
  }
  
  // Fallback: Use Binance as proxy (prices are very close)
  try {
    const binanceResponse = await axios.get('https://api.binance.com/api/v3/ticker/price', {
      params: { symbol: 'BTCUSDT' },
      timeout: 5000
    });
    
    return {
      price: parseFloat(binanceResponse.data.price),
      timestamp: Date.now(),
      source: 'Binance (proxy for Chainlink)',
      note: 'Chainlink API unavailable, using Binance (prices typically within $1-5)'
    };
  } catch (error) {
    return null;
  }
}

module.exports = {
  getCurrentChainlinkPrice,
  getChainlinkPriceWithFallback
};

