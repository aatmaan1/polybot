# BTC Market Discovery Status

## ✅ Successfully Discovered Markets

### 15-Minute Markets
- **Pattern**: `btc-updown-15m-{timestamp}`
- **Status**: ✅ Working perfectly
- **Found**: 7-9 live markets typically
- **Example**: `btc-updown-15m-1764252000`

### Hourly Markets (1h)
- **Pattern**: `bitcoin-up-or-down-{month}-{day}-{hour}{am/pm}-et`
- **Status**: ✅ Working perfectly
- **Found**: 40 live markets typically
- **Example**: `bitcoin-up-or-down-november-27-8am-et`

### 4-Hour Markets (4h)
- **Pattern**: `btc-updown-4h-{timestamp}` (aligned to ET timezone)
- **Status**: ✅ Working perfectly
- **Found**: 3-12 live markets typically
- **Example**: `btc-updown-4h-1764248400`
- **Note**: Timestamps align to ET (12AM, 4AM, 8AM, 12PM, 4PM, 8PM ET)

### Daily Markets
- **Pattern**: `bitcoin-up-or-down-on-{month}-{day}`
- **Status**: ✅ Working perfectly
- **Found**: 2 live markets typically
- **Example**: `bitcoin-up-or-down-on-november-27`

## ⚠️ Partially Discovered Markets

### Weekly Markets
- **Expected Patterns**:
  - `bitcoin-above-on-{month}-{day}`
  - "What price will Bitcoin hit November 24-30?"
  - Date ranges in questions
- **Status**: ⚠️ API search configured but not finding markets
- **Website**: Available at https://polymarket.com/crypto/weekly
- **Issue**: Markets may not be marked as "active" in API or use different query parameters

### Monthly Markets
- **Expected Patterns**:
  - `what-price-will-bitcoin-hit-in-{month}-{year}`
  - "What price will Bitcoin hit in November?"
- **Status**: ⚠️ API search configured but not finding markets
- **Website**: Available at https://polymarket.com/crypto/monthly
- **Issue**: Markets may not be marked as "active" in API or use different query parameters

## Current Discovery Methods

### 1. Slug Pattern Matching (Most Reliable)
- Direct API queries using known slug patterns
- Works for: 15m, 1h, 4h, daily markets

### 2. API Search Queries
- Broad searches with keywords: "bitcoin", "btc", "weekly", "monthly"
- Filters results for BTC-related markets
- Works for: Finding markets that don't follow exact slug patterns

### 3. Website Scraping (Available but not needed)
- Can scrape https://polymarket.com/crypto/weekly
- Can scrape https://polymarket.com/crypto/monthly
- Currently not used since APIs provide most data

## How to Use

### Get All Markets by Timeframe:
```bash
node list_all_timeframes.js
```

This will show:
- All live markets organized by timeframe
- URLs for each market
- End times and time remaining
- Condition IDs

### Get Specific Timeframe Markets:
- **15m**: Already included in `list_all_timeframes.js`
- **1h**: Run `node get_hourly_urls.js` or `node list_all_hourly_markets.js`
- **4h**: Included in `list_all_timeframes.js`
- **Daily**: Included in `list_all_timeframes.js`
- **Weekly**: Configured but markets not found via API
- **Monthly**: Configured but markets not found via API

## Next Steps for Weekly/Monthly Markets

If weekly/monthly markets need to be discovered:

1. **Option 1: Web Scraping**
   - Scrape https://polymarket.com/crypto/weekly
   - Scrape https://polymarket.com/crypto/monthly
   - Extract market slugs and query API for full details

2. **Option 2: Different API Parameters**
   - Try different query parameters
   - Check if markets use different "active" status
   - Look for resolved/closed markets that might still be queryable

3. **Option 3: Direct Slug Queries**
   - If specific weekly/monthly market slugs are known, query them directly
   - Example: `GET /markets?slug=what-price-will-bitcoin-hit-in-november-2025`

## Summary

✅ **Working**: 15m, 1h, 4h, daily markets (52+ live markets found)  
⚠️ **Configured but not finding**: Weekly, monthly markets  
📊 **Total Live Markets**: 52+ markets across 4 timeframes

The system is ready to discover weekly/monthly markets once they're accessible via the API or if web scraping is implemented for those specific pages.

