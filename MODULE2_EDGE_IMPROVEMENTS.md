# Module 2: Enhanced Edge Calculation

## Overview

The edge calculation logic has been significantly improved to provide more stable and precise trading recommendations. The new system considers multiple factors before recommending a trade.

## Key Improvements

### 1. **Signal Stability**
- **Problem**: Action recommendations were changing every 5 seconds, making it hard to make decisions
- **Solution**: Require 3 consecutive confirmations before recommending a trade
- **Implementation**: Edge history is tracked, and only stable signals (confirmed over 3 iterations) trigger BUY_UP or BUY_DOWN actions

### 2. **Price vs Strike Price Validation**
- **Problem**: When price is already above strike, suggesting BUY_DOWN doesn't make sense
- **Solution**: Validate action against current price position relative to strike price
- **Rules**:
  - BUY_UP: Valid if price is below strike (needs to go up) or within 2% of strike
  - BUY_DOWN: Valid if price is above strike (needs to go down) or within 2% of strike
  - Invalid if price is 2%+ in the opposite direction (already favorable)

### 3. **Orderbook Depth Consideration**
- **Problem**: Low liquidity markets can have poor execution
- **Solution**: Calculate orderbook depth score and adjust edge confidence
- **Implementation**: 
  - Analyzes top 5 bid/ask levels
  - Normalizes depth: $100+ = good (score 1.0), $10 = minimum (score 0.1)
  - Adjusts edge by depth factor (lower depth = lower confidence)

### 4. **Time Decay Factor**
- **Problem**: As market approaches end, odds stabilize and edge opportunities decrease
- **Solution**: Apply time decay factor based on remaining time
- **Implementation**:
  - >75% time remaining: Full opportunity (factor 1.0)
  - 25-75% time remaining: Moderate opportunity (factor 0.5)
  - <25% time remaining: Low opportunity (factor 0.3)
  - Adjusts edge by time decay factor

### 5. **Position Limits Enforcement**
- **Problem**: Need to respect max 3 positions per market rule
- **Solution**: Track positions per market and block trades when limit reached
- **Implementation**: 
  - Position tracker maintains count of UP and DOWN positions per market
  - Edge calculation checks position limits before recommending action
  - Clear positions when market expires

## Enhanced Edge Calculation

The new `calculateEdge()` function accepts additional options:

```javascript
const edge = calculateEdge(pUp, pmUp, {
  marketId: 'market-id',
  currentPrice: 65000,
  strikePrice: 64000,
  timeRemainingMs: 600000, // 10 minutes
  marketDurationMs: 900000, // 15 minutes
  orderbookUp: orderbookData,
  orderbookDown: orderbookData
});
```

### Return Object

```javascript
{
  edgeUp: 0.08,              // Adjusted edge UP (after depth & time decay)
  edgeDown: -0.05,           // Adjusted edge DOWN
  rawEdgeUp: 0.10,           // Raw edge UP (before adjustments)
  rawEdgeDown: -0.07,        // Raw edge DOWN
  pUp: 0.65,                 // Model probability
  pmUp: 0.55,                // Market probability
  action: 'BUY_UP',          // Action recommendation
  reason: 'Stable edge...',  // Detailed reason
  stable: true,               // Whether signal is stable
  orderbookDepth: {
    up: 0.8,                  // UP token depth score
    down: 0.6                 // DOWN token depth score
  },
  timeDecayFactor: 0.5,       // Time decay factor
  positionLimits: {
    canBuyUp: true,           // Can add UP position
    canBuyDown: true,         // Can add DOWN position
    upCount: 1,               // Current UP positions
    downCount: 0              // Current DOWN positions
  },
  priceValidation: {
    up: { valid: true, reason: '...' },
    down: { valid: false, reason: '...' }
  },
  timestamp: 1234567890
}
```

## Position Tracker

New module `src/bot/position_tracker.js` tracks positions per market:

```javascript
const positionTracker = require('./src/bot/position_tracker');

// Check if can add position
const check = positionTracker.canAddPosition(marketId, 'UP', 3);
if (check.allowed) {
  // Add position
  positionTracker.addPosition(marketId, 'UP', positionData);
}

// Clear when market expires
positionTracker.clearMarket(marketId);
```

## Usage in Test Script

The `test_module2.js` sandbox now displays:
- Raw vs Adjusted edge
- Orderbook depth scores
- Time decay factor
- Position limits status
- Price validation results
- Signal stability status

## Integration Points

### Updated Files:
1. **`src/model/edge.js`** - Enhanced edge calculation
2. **`src/bot/position_tracker.js`** - New position tracking module
3. **`src/bot/strategy.js`** - Updated to pass options to edge calculation
4. **`test_module2.js`** - Updated to use enhanced edge calculation and display

### Edge History Management:
- Call `clearEdgeHistory()` when switching markets
- History automatically maintains last 6 iterations (2x HISTORY_SIZE)
- Only stable signals (3+ confirmations) trigger trades

## Benefits

1. **More Stable Recommendations**: No more flip-flopping every 5 seconds
2. **Smarter Decisions**: Considers price position, liquidity, and time remaining
3. **Position Management**: Enforces max 3 positions per market rule
4. **Better Risk Management**: Lower confidence in low-liquidity or near-expiry markets
5. **Precise Entry**: Only recommends trades when all conditions align

## Configuration

Edge calculation parameters can be adjusted in `src/model/edge.js`:
- `HISTORY_SIZE = 3` - Number of confirmations required
- `MIN_EDGE_THRESHOLD = 0.08` - Minimum edge to consider (8%)
- Price validation threshold: 2% deviation from strike
- Orderbook depth normalization: $100 = good, $10 = minimum
- Time decay thresholds: 75% and 25% time remaining

