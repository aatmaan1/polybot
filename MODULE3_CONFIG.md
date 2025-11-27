# Module 3 Configuration Guide

## Overview
Module 3 handles Polymarket data retrieval:
- Market discovery (finding BTC-15m markets)
- Orderbook retrieval via CLOB client
- Odds/probability extraction

## Configuration Requirements

### 1. Secrets Configuration
Ensure `config/secrets.env` contains:
```env
PRIVATE_KEY=your_polygon_private_key_here
```

The private key is required for CLOB client initialization. It should be a Polygon (chainId: 137) wallet private key.

### 2. API Endpoints
Module 3 uses:
- **Gamma API**: `https://gamma-api.polymarket.com` - For market discovery
- **CLOB Client**: `@polymarket/clob-client` - For orderbook and trading

## Improvements Made

### 1. Enhanced Orderbook Mapping (`mapper.js`)
- Now handles multiple orderbook formats:
  - Array format: `[[price, size], ...]`
  - Object format: `[{price, size}, ...]`
- Validates and filters invalid orders
- Sorts bids (descending) and asks (ascending)

### 2. Improved Market Discovery (`gamma.js`)
- Multiple search strategies with different parameters
- Better filtering for BTC-15m markets
- Time-based market matching
- Handles duplicates and edge cases
- More robust error handling

### 3. Enhanced Orderbook Retrieval (`clob.js`)
- Better validation of conditionId and tokenId
- Improved error messages
- Validates orderbook structure after mapping
- Handles empty or invalid responses gracefully

### 4. Robust Odds Extraction (`odds.js`)
- Validates orderbook structure before extraction
- Handles different data formats
- Clamps probabilities to valid range (0-1)
- Better error handling for edge cases

## Token ID Convention
- **Token ID 0**: UP/YES outcome
- **Token ID 1**: DOWN/NO outcome

This is consistent throughout the codebase.

## Testing Module 3

Run the verification script:
```bash
node test_module3.js
```

This will test:
1. ✅ Market discovery (finding BTC-15m markets)
2. ✅ Current market finding (matching current 15-minute interval)
3. ✅ CLOB client initialization
4. ✅ Orderbook retrieval (UP token)
5. ✅ Best bid/ask extraction
6. ✅ Market odds/probability extraction
7. ✅ Orderbook retrieval (DOWN token) and probability validation

## Expected Output

When Module 3 is configured correctly, you should see:
- Multiple BTC-15m markets found
- Current market successfully identified
- CLOB client initialized
- Orderbooks retrieved with valid bid/ask data
- Market odds between 0 and 1
- UP + DOWN probabilities sum to ~1.0

## Common Issues

### Issue: "No markets found"
**Solution**: 
- Check internet connection
- Verify Polymarket API is accessible
- Check if BTC-15m markets exist on Polymarket
- Review market filtering logic in `gamma.js`

### Issue: "CLOB initialization failed"
**Solution**:
- Verify `PRIVATE_KEY` is set in `config/secrets.env`
- Ensure private key is valid Polygon wallet key
- Check that `@polymarket/clob-client` package is installed

### Issue: "Empty orderbook"
**Solution**:
- Verify market ID is correct
- Check if market has liquidity
- Ensure token ID (0 or 1) is correct for the outcome
- Market might be closed or have no orders

### Issue: "Invalid probability"
**Solution**:
- Check orderbook data structure
- Verify bid/ask prices are valid numbers
- Ensure prices are between 0 and 1 (they should be probabilities)

## Data Flow

```
1. Market Discovery (gamma.js)
   └─> findBTC15mMarkets() → List of BTC-15m markets
   └─> findCurrentBTC15mMarket() → Current active market

2. Orderbook Retrieval (clob.js)
   └─> getOrderbook(conditionId, tokenId) → Raw orderbook
   └─> mapOrderbook() → Unified format

3. Odds Extraction (odds.js)
   └─> extractUpProbability(orderbook) → Probability (0-1)
   └─> getBestBidAsk(orderbook) → {bid, ask, bidSize, askSize}
```

## Integration with Module 2

Module 3 provides `marketOdds` (probability) to Module 2:
- Module 2 compares `prediction.p_up` (model probability) vs `marketOdds` (market probability)
- Edge = `prediction.p_up - marketOdds`
- Signal generated based on edge magnitude

## Next Steps

After verifying Module 3:
1. Run `node test_module3.js` to verify all components
2. Check logs for any warnings or errors
3. Verify market odds are reasonable (typically 0.3-0.7 range)
4. Ensure orderbooks have sufficient liquidity
5. Return to Module 2 evaluation once Module 3 is confirmed working

