# Price to Beat - Important Note

## Current Status

✅ **Start/End Times**: Now correctly parsed from slug timestamp  
✅ **Token IDs**: Correctly extracted  
✅ **Live Price**: Retrieved from Binance  
⚠️ **Price to Beat**: Currently using Binance, but market uses **Chainlink**

## Issue

The market resolution uses **Chainlink BTC/USD** price feed (as stated in market description), not Binance BTC/USDT. The "Price to Beat" shown on Polymarket website ($91,287.25) may differ from Binance price ($91,300.00) because:

1. **Different price source**: Chainlink vs Binance
2. **Different pair**: BTC/USD vs BTC/USDT  
3. **Different timing**: Price captured at exact market start vs candle open

## Next Steps

To get the exact "Price to Beat" as shown on the website:

1. **Option 1**: Query Chainlink API for historical BTC/USD price at market start timestamp
2. **Option 2**: Scrape the price from the Polymarket website directly
3. **Option 3**: Check if Polymarket API exposes this price in market metadata

## Current Implementation

- Uses Binance 15-minute candle open price as proxy
- Notes that actual resolution uses Chainlink
- Displays both Binance price and note about Chainlink

## Market Resolution Rule

- **UP**: If Chainlink closing price >= Chainlink opening price
- **DOWN**: If Chainlink closing price < Chainlink opening price

The opening price is the Chainlink BTC/USD price at the exact moment the market period starts (timestamp in slug).

