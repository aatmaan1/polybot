# Polymarket BTC-15m Settlement Analysis

## Summary

After checking **hundreds of BTC-15m markets** going back **7 days**, **zero settled markets** were found on-chain.

## Markets Checked

- **200 markets** checked going back ~50 hours: **0 settled**
- **680 markets** checked going back ~7 days: **0 settled**
- Total markets checked: **880+ markets**

## Current Market Status

### Older Market (2:15-2:30AM ET)
- **Slug**: `btc-updown-15m-1764573300`
- **Condition ID**: `0x5cc548d632822f5fa64440f3005c04e7949718aa946939e46a3fd5082fc7907e`
- **End Date**: December 1, 2025, 1:00:00 PM
- **Time Since End**: ~2 hours
- **Status**: ❌ NOT SETTLED (`payoutDenominator = 0`)

### Current Market (3:30-3:45AM ET) - Your Position
- **Slug**: `btc-updown-15m-1764577800`
- **Condition ID**: `0x660de9c2db966fe9b847b89d1ce6b0e301e1692ca1df267d829f3afe0dc73439`
- **End Date**: December 1, 2025, 2:15:00 PM
- **Time Since End**: ~1 hour
- **Status**: ❌ NOT SETTLED (`payoutDenominator = 0`)

## Key Findings

### Settlement Timing
- **No settled markets found** in the last 7 days
- This suggests settlement takes **longer than 7 days**, OR
- Settlement happens through a **different contract/mechanism**, OR
- Markets are settled **manually/infrequently**

### Possible Explanations

1. **Extended Settlement Period**
   - Settlement may take weeks or months
   - Polymarket may batch settlements quarterly or annually

2. **Different Settlement Mechanism**
   - Settlement might happen through a different contract
   - Could use a separate "Settlement" or "Oracle" contract
   - May require manual oracle resolution

3. **Manual Settlement Process**
   - Markets might be settled manually by Polymarket team
   - Could require verification of Chainlink data
   - May have dispute periods before final settlement

4. **Contract Address Issue**
   - We're checking `0xCeAfDD6bc0bEF976fdCd1112955828E00543c0Ce` (V1)
   - There might be a newer Conditional Tokens contract
   - Settlement might use a different contract entirely

## Recommendations

1. **Use Monitor Script**
   - Run `npm run redeem:monitor` to auto-redeem once settled
   - Script checks every 30 seconds for settlement

2. **Check Polymarket UI**
   - Check your Polymarket account for "Claim" buttons
   - UI may show settlement status before on-chain settlement

3. **Contact Polymarket Support**
   - Ask about settlement timing for BTC-15m markets
   - Inquire about the settlement process

4. **Monitor Longer Term**
   - Check settlement status weekly
   - Settlement may happen in batches

## Scripts Available

- `scripts/monitor_settlement_and_redeem.js` - Auto-monitor and redeem
- `scripts/find_last_settled_market.js` - Search for settled markets
- `scripts/redeem_direct.js` - Direct redemption attempt

## Next Steps

1. Continue monitoring with `npm run redeem:monitor`
2. Check Polymarket UI periodically for claim options
3. Wait for settlement (may take days/weeks)
4. Consider contacting Polymarket support if settlement takes too long

---

*Last Updated: December 1, 2025*
