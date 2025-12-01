# Fixed: getContracts is not a function

## Problem
The `@polymarket/order-utils` v2.0.0 package doesn't export `getContracts` function, causing errors when starting the bot.

## Solution
Created a workaround file `src/utils/contracts.js` that provides the `getContracts` function with the correct contract addresses.

## Changes Made

1. **Created `src/utils/contracts.js`** with:
   - `getContracts(chainId)` function
   - Correct Polymarket Exchange address: `0x4bFb41d5B3570DeFd03C39a9A4D8dE6Bd8B8982E`
   - CTF contract: `0x4D97DCd97eC945f40cF65F87097ACe5EA0476045`
   - USDC.e contract: `0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174`

2. **Updated imports**:
   - `src/bot/polybot-trader.js`: Changed from `@polymarket/order-utils` to `../utils/contracts`
   - `src/polymarket/clob.js`: Changed from `@polymarket/order-utils` to `../utils/contracts`

## Verification

The fix has been verified:
- ✅ `contracts.js` module loads correctly
- ✅ `getContracts(137)` returns correct addresses
- ✅ `polybot-trader.js` module loads without errors

## Next Steps

1. **Restart the server** to clear any cached modules:
   ```bash
   # Stop the current server (Ctrl+C)
   npm run server
   ```

2. **Try starting the bot again** from the frontend

The error should now be resolved!


