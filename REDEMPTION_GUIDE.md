# Polymarket CTF Redemption Guide

## ✅ Successful Redemption Completed!

**Transaction:** [0x702ee24234d1a3b9feed0e52a9b55d6a94a9225a5b5ce68b531376ddd89755b9](https://polygonscan.com/tx/0x702ee24234d1a3b9feed0e52a9b55d6a94a9225a5b5ce68b531376ddd89755b9)

**Amount Received:** 10.0 USDC.e

---

## 🔑 Key Learnings

### The Critical Mistake
We were using the **WRONG conditionId**. The conditionId must match the specific market you traded on.

| What We Used (WRONG) | What We Needed (CORRECT) |
|---------------------|-------------------------|
| `0xa31595...5724` | `0x660de9...73439` |
| A different market where DOWN won | "Bitcoin Up or Down - Dec 1, 3:30AM-3:45AM ET" where UP won |

### How to Get the CORRECT conditionId

**Method 1: From Gamma API (Recommended)**
```javascript
const axios = require('axios');
const slug = 'btc-updown-15m-1764577800';  // From market URL
const response = await axios.get(`https://gamma-api.polymarket.com/markets?slug=${slug}`);
const conditionId = response.data[0].conditionId;
```

**Method 2: From CLOB Market Data**
The CLOB API returns market information including the conditionId in full market endpoints.

---

## 📋 Correct Redemption Flow

### Step 1: Get Market Data
```javascript
// Get conditionId from Gamma API using market slug
const marketData = await getConditionIdFromSlug('btc-updown-15m-1764577800');
const conditionId = marketData.conditionId;
```

### Step 2: Check Settlement Status
```javascript
const denominator = await ctf.payoutDenominator(conditionId);
const isSettled = denominator > 0n;

// Check which outcome won (0-indexed)
const upPayout = await ctf.payoutNumerators(conditionId, 0);   // Index 0 = UP
const downPayout = await ctf.payoutNumerators(conditionId, 1); // Index 1 = DOWN
```

### Step 3: Compute Position IDs
```javascript
// Use CTF contract functions
const upCollectionId = await ctf.getCollectionId(ZERO_PARENT, conditionId, 1);
const upPositionId = await ctf.getPositionId(USDC_E, upCollectionId);
```

**IMPORTANT:** The `positionId` computed by CTF equals the CLOB `tokenId`!

### Step 4: Check Token Balance
```javascript
const balance = await ctf.balanceOf(walletAddress, positionId);
```

### Step 5: Redeem
```javascript
// IndexSets: 1 = UP/YES, 2 = DOWN/NO
await ctf.redeemPositions(
  USDC_E,                // Collateral token
  ZERO_PARENT,           // parentCollectionId (always 0x0...0 for direct positions)
  conditionId,           // The market's condition ID
  [1]                    // Array of index sets to redeem
);
```

---

## 🏗️ Contract Addresses (Polygon)

| Contract | Address |
|----------|---------|
| **CTF (Conditional Token Framework)** | `0x4D97DCd97eC945f40cF65F87097ACe5EA0476045` |
| **USDC.e (Collateral)** | `0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174` |
| **Polymarket Exchange** | `0x4bFb41d5B3570DeFd03C39a9A4D8dE6Bd8B8982E` |

---

## 🔧 Usage

### Run Redemption Script
```bash
# Using market slug
node scripts/ctf_redemption.js btc-updown-15m-1764577800

# Using direct conditionId (modify script)
node scripts/ctf_redemption.js
```

---

## ⚠️ Common Mistakes to Avoid

1. **Wrong conditionId** - Always verify conditionId matches your specific market
2. **Wrong indexSet** - Use 1 for UP/YES, 2 for DOWN/NO
3. **Wrong CTF contract** - Must use `0x4D97DCd97eC945f40cF65F87097ACe5EA0476045`
4. **Wrong collateral** - Polymarket uses USDC.e (`0x2791Bca...`)
5. **Not checking settlement** - Verify `payoutDenominator > 0` before redeeming
6. **Trying to redeem losing position** - Only winning outcomes pay out

---

## 📊 CTF Payout System

For binary markets (UP/DOWN):
- `payoutDenominator`: Total payout units (usually 1)
- `payoutNumerators(conditionId, 0)`: Payout for outcome 0 (UP)
- `payoutNumerators(conditionId, 1)`: Payout for outcome 1 (DOWN)

If UP wins: `payout[0] = 1, payout[1] = 0`
If DOWN wins: `payout[0] = 0, payout[1] = 1`

Each winning token redeems for `(balance * numerator) / denominator` USDC.e

---

## 📁 Files

- `scripts/ctf_redemption.js` - Complete redemption module
- `scripts/monitor_settlement_and_redeem.js` - Auto-monitor and redeem
- `scripts/auto_redeem.js` - Scan for all redeemable positions

---

*Last Updated: December 1, 2025*




