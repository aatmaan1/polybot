/**
 * Polymarket Web Scraper
 * Scrapes live BTC markets directly from Polymarket website
 * Since Gamma API doesn't return all live markets, we scrape the website
 */

const axios = require('axios');
const cheerio = require('cheerio');
const { parse: parseUrl } = require('url');

const POLYMARKET_BASE = 'https://polymarket.com';
const POLYMARKET_API = 'https://gamma-api.polymarket.com';

/**
 * Extract market data from Polymarket event page
 * Uses cheerio to parse HTML and extract embedded JSON data
 */
async function scrapeMarketPage(marketSlug) {
  try {
    const url = `${POLYMARKET_BASE}/event/${marketSlug}`;
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      },
      timeout: 15000
    });

    const html = response.data;
    const $ = cheerio.load(html);
    
    // Try to find __NEXT_DATA__ script tag (Next.js apps)
    const nextDataScript = $('#__NEXT_DATA__').html();
    if (nextDataScript) {
      try {
        const nextData = JSON.parse(nextDataScript);
        // Navigate through Next.js data structure
        if (nextData.props?.pageProps?.market) {
          return nextData.props.pageProps.market;
        }
        if (nextData.props?.pageProps?.initialMarket) {
          return nextData.props.pageProps.initialMarket;
        }
        if (nextData.props?.pageProps?.data?.market) {
          return nextData.props.pageProps.data.market;
        }
      } catch (e) {
        console.warn('[WebScraper] Failed to parse __NEXT_DATA__:', e.message);
      }
    }
    
    // Try all script tags for JSON data
    $('script').each((i, elem) => {
      const scriptContent = $(elem).html();
      if (!scriptContent) return;
      
      // Look for market-related JSON
      const jsonMatches = scriptContent.match(/\{[\s\S]{0,2000}"condition_id"[\s\S]{0,2000}\}/g);
      if (jsonMatches) {
        for (const match of jsonMatches) {
          try {
            const data = JSON.parse(match);
            if (data.condition_id || data.id) {
              return data;
            }
          } catch (e) {
            // Not valid JSON, continue
          }
        }
      }
    });
    
    // Try to extract condition ID from page metadata
    const conditionIdMatch = html.match(/"condition_id"\s*:\s*"([^"]+)"/);
    if (conditionIdMatch) {
      const conditionId = conditionIdMatch[1];
      // Try to fetch from API using condition ID
      try {
        const apiResponse = await axios.get(`${POLYMARKET_API}/markets/${conditionId}`, {
          timeout: 10000
        });
        if (apiResponse.data) {
          return apiResponse.data;
        }
      } catch (e) {
        // API call failed
      }
    }
    
    return null;
  } catch (error) {
    if (error.response?.status === 404) {
      // Market doesn't exist
      return null;
    }
    console.error(`[WebScraper] Error scraping ${marketSlug}:`, error.message);
    return null;
  }
}

/**
 * Scrape Live Odds from Polymarket website
 * Extracts bestBid/bestAsk from the Next.js __NEXT_DATA__ structure
 * Path: queries[2].state.data.markets[0] (for /api/event/slug endpoint)
 */
async function scrapeLiveOdds(marketSlug) {
  try {
    const url = `${POLYMARKET_BASE}/event/${marketSlug}`;
    
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      },
      timeout: 15000
    });

    const html = response.data;
    const $ = cheerio.load(html);
    
    // Look for __NEXT_DATA__ script tag (Next.js apps)
    const nextDataScript = $('#__NEXT_DATA__').html();
    if (nextDataScript) {
      try {
        const nextData = JSON.parse(nextDataScript);
        
        // The odds are in queries[2] for /api/event/slug endpoint
        const queries = nextData.props?.pageProps?.dehydratedState?.queries || [];
        
        // Find the query for /api/event/slug
        for (const query of queries) {
          const queryKey = query.queryKey;
          if (Array.isArray(queryKey) && 
              queryKey[0] === '/api/event/slug' && 
              queryKey[1] === marketSlug) {
            
            const marketData = query.state?.data?.markets?.[0];
            if (marketData) {
              if (marketData.bestBid !== undefined && marketData.bestAsk !== undefined &&
                  marketData.bestBid !== null && marketData.bestAsk !== null) {
                const bestBid = parseFloat(marketData.bestBid);
                const bestAsk = parseFloat(marketData.bestAsk);
                const midPrice = (bestBid + bestAsk) / 2;
                
                return {
                  bestBid,
                  bestAsk,
                  midPrice,
                  oddsUp: midPrice,
                  oddsDown: 1 - midPrice,
                  outcomePrices: marketData.outcomePrices || null,
                  source: 'website_scraping'
                };
              }
            }
          }
        }
        
        // Fallback: search all queries for market data with bestBid/bestAsk
        for (const query of queries) {
          const marketData = query.state?.data?.markets?.[0];
          if (marketData && marketData.bestBid !== undefined && marketData.bestAsk !== undefined) {
            const bestBid = parseFloat(marketData.bestBid);
            const bestAsk = parseFloat(marketData.bestAsk);
            const midPrice = (bestBid + bestAsk) / 2;
            
            return {
              bestBid,
              bestAsk,
              midPrice,
              oddsUp: midPrice,
              oddsDown: 1 - midPrice,
              outcomePrices: marketData.outcomePrices || null,
              source: 'website_scraping'
            };
          }
        }
        
      } catch (e) {
        console.warn('[WebScraper] Failed to parse __NEXT_DATA__ for odds:', e.message);
      }
    }
    
    return null;
  } catch (error) {
    if (error.response?.status === 404) {
      return null;
    }
    console.error(`[WebScraper] Error scraping odds for ${marketSlug}:`, error.message);
    return null;
  }
}

/**
 * Scrape Price to Beat from Polymarket website
 * Extracts the opening price from the Next.js data structure
 */
async function scrapePriceToBeat(marketSlug) {
  try {
    const url = `${POLYMARKET_BASE}/event/${marketSlug}`;
    
    // Extract timestamp from slug - handle all timeframe formats
    let ts = null;
    const timeframePatterns = [
      'btc-updown-15m-',
      'btc-updown-1h-',
      'btc-updown-4h-',
      'bitcoin-up-or-down-15m-',
      'bitcoin-up-or-down-1h-',
      'bitcoin-up-or-down-4h-'
    ];
    
    for (const pattern of timeframePatterns) {
      if (marketSlug.includes(pattern)) {
        const timestampStr = marketSlug.split(pattern)[1];
        if (timestampStr) {
          ts = parseInt(timestampStr);
          break;
        }
      }
    }
    
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      },
      timeout: 15000
    });

    const html = response.data;
    const $ = cheerio.load(html);
    
    // Try to find __NEXT_DATA__ script tag (Next.js apps)
    const nextDataScript = $('#__NEXT_DATA__').html();
    if (nextDataScript) {
      try {
        const nextData = JSON.parse(nextDataScript);
        
        // Search all queries for price data (not just queries[5])
        const queries = nextData.props?.pageProps?.dehydratedState?.queries || [];
        
        // First, try to find the market data query with priceToBeat or openPrice
        for (const query of queries) {
          const queryKey = query.queryKey;
          
          // Check for /api/event/slug endpoint - this contains the priceToBeat
          if (Array.isArray(queryKey) && queryKey[0] === '/api/event/slug') {
            const marketData = query.state?.data?.markets?.[0];
            if (marketData) {
              // Check for priceToBeat in outcomes (this is the most reliable)
              if (marketData.outcomes && Array.isArray(marketData.outcomes)) {
                for (const outcome of marketData.outcomes) {
                  if (outcome.priceToBeat !== undefined && outcome.priceToBeat !== null) {
                    console.log(`[WebScraper] Found priceToBeat in outcomes: $${outcome.priceToBeat}`);
                    return outcome.priceToBeat;
                  }
                }
              }
              
              // Check for openPrice in market data
              if (marketData.openPrice !== undefined && marketData.openPrice !== null) {
                console.log(`[WebScraper] Found openPrice in market data: $${marketData.openPrice}`);
                return marketData.openPrice;
              }
            }
          }
        }
        
        // Search all queries for results with openPrice
        for (const query of queries) {
          const results = query?.state?.data?.data?.results || query?.state?.data?.results;
          
          if (results && Array.isArray(results) && results.length > 0) {
            if (ts) {
              const marketStart = new Date(ts * 1000);
              
              // First, try to find exact match by startTime
              for (const result of results) {
                if (result.openPrice !== undefined && result.startTime) {
                  const resultStart = new Date(result.startTime);
                  const diff = Math.abs(resultStart - marketStart);
                  
                  if (diff < 60 * 1000) { // Within 1 minute
                    console.log(`[WebScraper] Found openPrice by startTime match: $${result.openPrice}`);
                    return result.openPrice;
                  }
                }
              }
              
              // If no exact match, find the result that ends at our market start time
              for (const result of results) {
                if (result.endTime && result.closePrice !== undefined) {
                  const resultEnd = new Date(result.endTime);
                  const diff = Math.abs(resultEnd - marketStart);
                  
                  if (diff < 60 * 1000) { // Within 1 minute
                    console.log(`[WebScraper] Found closePrice by endTime match: $${result.closePrice}`);
                    return result.closePrice;
                  }
                }
              }
            }
            
            // Fallback: return the most recent openPrice from this result set
            for (let i = results.length - 1; i >= 0; i--) {
              if (results[i].openPrice !== undefined) {
                console.log(`[WebScraper] Found openPrice (fallback, latest): $${results[i].openPrice}`);
                return results[i].openPrice;
              }
            }
          }
        }
        
        // Final fallback: Search the entire pageProps for priceToBeat
        const searchForPrice = (obj, path = '', depth = 0) => {
          if (!obj || typeof obj !== 'object' || depth > 8) return null;
          
          // Check for priceToBeat directly (most reliable)
          if (obj.priceToBeat !== undefined && obj.priceToBeat !== null && typeof obj.priceToBeat === 'number') {
            console.log(`[WebScraper] Found priceToBeat at ${path}: $${obj.priceToBeat}`);
            return obj.priceToBeat;
          }
          
          // Check for openPrice if it looks like a BTC price (> $1000)
          if (obj.openPrice !== undefined && obj.openPrice !== null && typeof obj.openPrice === 'number' && obj.openPrice > 1000) {
            console.log(`[WebScraper] Found openPrice at ${path}: $${obj.openPrice}`);
            return obj.openPrice;
          }
          
          // Recursively search
          for (const key of Object.keys(obj)) {
            const result = searchForPrice(obj[key], `${path}.${key}`, depth + 1);
            if (result !== null) return result;
          }
          
          return null;
        };
        
        const deepSearchPrice = searchForPrice(nextData.props?.pageProps, 'pageProps', 0);
        if (deepSearchPrice !== null) {
          return deepSearchPrice;
        }
        
      } catch (e) {
        console.warn('[WebScraper] Failed to parse __NEXT_DATA__ for price:', e.message);
      }
    }
    
    return null;
  } catch (error) {
    if (error.response?.status === 404) {
      return null;
    }
    console.error(`[WebScraper] Error scraping price for ${marketSlug}:`, error.message);
    return null;
  }
}

/**
 * Search Polymarket website for BTC markets
 * Tries multiple API endpoints that the website might use
 */
async function searchWebsite(query) {
  const results = [];
  
  // Try different API endpoints
  const endpoints = [
    `${POLYMARKET_BASE}/api/search`,
    `${POLYMARKET_API}/search`,
    `${POLYMARKET_API}/markets/search`
  ];
  
  for (const endpoint of endpoints) {
    try {
      const response = await axios.get(endpoint, {
      params: {
          q: query,
          query: query,
          type: 'market',
        active: true
      },
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
          'Accept': 'application/json',
          'Referer': POLYMARKET_BASE
        },
      timeout: 10000
    });
    
      if (response.data) {
        if (Array.isArray(response.data)) {
          results.push(...response.data);
        } else if (response.data.results && Array.isArray(response.data.results)) {
          results.push(...response.data.results);
        } else if (response.data.data && Array.isArray(response.data.data)) {
          results.push(...response.data.data);
        }
    }
  } catch (error) {
      // Endpoint doesn't exist or failed, try next
      continue;
    }
  }
  
  return results;
}

/**
 * Scrape Polymarket browse/explore page for BTC markets
 * Uses cheerio to parse HTML and extract market links
 */
async function scrapeBrowsePage(category = 'crypto') {
  try {
    const url = `${POLYMARKET_BASE}/browse/${category}`;
    const response = await axios.get(url, {
        headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        'Accept': 'text/html'
        },
      timeout: 10000
      });
      
      const html = response.data;
    const $ = cheerio.load(html);
    
    const slugs = [];
    
    // Extract market slugs from links
    $('a[href*="/event/"]').each((i, elem) => {
      const href = $(elem).attr('href');
      if (href) {
        const match = href.match(/\/event\/([^?]+)/);
        if (match) {
          slugs.push(match[1]);
        }
      }
    });
    
    // Also try to extract from __NEXT_DATA__
    const nextDataScript = $('#__NEXT_DATA__').html();
    if (nextDataScript) {
        try {
        const nextData = JSON.parse(nextDataScript);
        // Look for markets in the data structure
        const extractMarkets = (obj) => {
          if (Array.isArray(obj)) {
            obj.forEach(item => extractMarkets(item));
          } else if (obj && typeof obj === 'object') {
            if (obj.slug && (obj.slug.includes('btc') || obj.slug.includes('bitcoin'))) {
              slugs.push(obj.slug);
            }
            Object.values(obj).forEach(val => extractMarkets(val));
          }
        };
        extractMarkets(nextData);
      } catch (e) {
        // Failed to parse
      }
    }
    
    // Filter for BTC-related slugs and remove duplicates
    const uniqueSlugs = [...new Set(slugs.filter(slug => 
      slug.toLowerCase().includes('btc') || 
      slug.toLowerCase().includes('bitcoin') ||
      slug.toLowerCase().includes('updown')
    ))];
    
    return uniqueSlugs;
  } catch (error) {
    console.error('[WebScraper] Error scraping browse page:', error.message);
    return [];
  }
}

/**
 * Find BTC-15m markets by checking known patterns
 * Based on URL pattern: btc-updown-15m-{timestamp}
 * Also tries Gamma API with slug parameter
 */
async function findBTC15mMarketsByPattern() {
  const markets = [];
  const now = Math.floor(Date.now() / 1000);
  const fifteenMinutes = 15 * 60;
    
  // Check current and next few 15-minute intervals
  // BTC-15m markets use Unix timestamp rounded to 15-minute intervals
  for (let i = 0; i < 12; i++) {
    // Calculate 15-minute interval timestamp
    const intervalTimestamp = Math.floor(now / fifteenMinutes) * fifteenMinutes - (i * fifteenMinutes);
    const slug = `btc-updown-15m-${intervalTimestamp}`;
    
    try {
      // Try Gamma API first with slug
      try {
        const apiResponse = await axios.get(`${POLYMARKET_API}/markets`, {
          params: {
            slug: slug,
            active: true
          },
          timeout: 5000
        });
        
        if (apiResponse.data && Array.isArray(apiResponse.data) && apiResponse.data.length > 0) {
          markets.push({
            ...apiResponse.data[0],
            slug: slug,
            source: 'gamma_api_slug'
          });
          continue; // Found via API, skip scraping
        }
      } catch (apiError) {
        // API doesn't support slug search, try scraping
      }
      
      // Try scraping the page
      const marketData = await scrapeMarketPage(slug);
      if (marketData) {
          markets.push({
          ...marketData,
            slug: slug,
          source: 'web_scraper'
          });
        }
      
      // Small delay to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 300));
    } catch (error) {
      // Market doesn't exist, continue
    }
  }
  
  return markets;
}

/**
 * Scrape live BTC markets from Polymarket website
 * Combines multiple scraping strategies
 */
async function scrapeLiveBTCMarkets() {
  console.log('[WebScraper] Scraping Polymarket website for live BTC markets...');
  
  const allMarkets = [];
  const seenIds = new Set();
  
  try {
    // Strategy 1: Search website for BTC markets
    console.log('[WebScraper] Searching website for BTC markets...');
    const searchResults = await searchWebsite('BTC');
    for (const market of searchResults) {
      const id = market.condition_id || market.id;
      if (id && !seenIds.has(id)) {
        seenIds.add(id);
        allMarkets.push({ ...market, source: 'website_search' });
      }
    }
    
    // Strategy 2: Scrape browse page
    console.log('[WebScraper] Scraping browse page...');
    const browseSlugs = await scrapeBrowsePage('crypto');
    for (const slug of browseSlugs.slice(0, 20)) { // Limit to avoid too many requests
      try {
        const marketData = await scrapeMarketPage(slug);
        if (marketData) {
          const id = marketData.condition_id || marketData.id;
          if (id && !seenIds.has(id)) {
            seenIds.add(id);
            allMarkets.push({ ...marketData, slug, source: 'browse_page' });
          }
        }
        await new Promise(resolve => setTimeout(resolve, 300));
      } catch (error) {
        // Skip failed pages
      }
    }
    
    // Strategy 3: Check BTC-15m pattern
    console.log('[WebScraper] Checking BTC-15m market patterns...');
    const patternMarkets = await findBTC15mMarketsByPattern();
    for (const market of patternMarkets) {
      const id = market.condition_id || market.id;
      if (id && !seenIds.has(id)) {
        seenIds.add(id);
        allMarkets.push(market);
      }
    }
    
    // Filter for live BTC markets
    const now = Date.now();
    const liveMarkets = allMarkets.filter(market => {
      const title = (market.question || market.title || '').toLowerCase();
      const slug = (market.slug || '').toLowerCase();
      
      // Must be BTC-related
      const isBTC = title.includes('btc') || 
                    title.includes('bitcoin') ||
                    slug.includes('btc') ||
                    slug.includes('bitcoin');
      
      if (!isBTC) return false;
      
      // Must not be expired
      const endDate = market.end_date_iso || market.endDate;
      if (endDate) {
        const endTime = new Date(endDate).getTime();
        if (endTime < now) return false;
      }
      
      return true;
    });
    
    // Sort by end date
    liveMarkets.sort((a, b) => {
      const aEnd = new Date(a.end_date_iso || a.endDate || 0).getTime();
      const bEnd = new Date(b.end_date_iso || b.endDate || 0).getTime();
      return aEnd - bEnd;
    });
    
    console.log(`[WebScraper] Found ${liveMarkets.length} live BTC markets from website`);
    
    return liveMarkets;
    
  } catch (error) {
    console.error('[WebScraper] Error scraping website:', error.message);
    return [];
    }
  }
  
/**
 * Get market data from website by slug
 */
async function getMarketBySlug(slug) {
  return await scrapeMarketPage(slug);
}

module.exports = {
  scrapeLiveBTCMarkets,
  scrapeMarketPage,
  findBTC15mMarketsByPattern,
  getMarketBySlug,
  searchWebsite,
  scrapeBrowsePage,
  scrapePriceToBeat,
  scrapeLiveOdds
};
