# Module 2: Position Accountability & Near-End Market Logic Improvements

## Overview

This document describes the improvements made to Module 2 to address two critical issues:

1. **Position Accountability**: Recommendations now persist and are tracked until explicitly exited or market ends
2. **Near-End Market Logic**: Enhanced analysis of orderbook consolidation, time remaining, and price distance from strike

## Changes Made

### 1. New Module: Recommendation Tracker (`src/model/recommendation_tracker.js`)

**Purpose**: Tracks active recommendations and provides HOLD/EXIT/NEW actions

**Key Features**:
- Stores each recommendation with: direction, timestamp, entry price, reason, status
- Enforces minimum hold time (configurable, default 60 seconds)
- Evaluates existing recommendations BEFORE suggesting new ones
- Provides explicit HOLD/EXIT actions for each recommendation

**Exit Conditions**:
1. Edge flipped (opposite direction has strong edge > 8%)
2. Edge disappeared (both directions weak < 3%)
3. Market closing logic (certainty > 90% and on wrong side)
4. Orderbook consolidation (opposite direction consolidating > 60%)
5. Time-based exit (near end < 5% time with weak edge)

**Configuration**:
- `minHoldTimeSeconds`: Minimum time to hold recommendation (default: 60)
- `edgeFlipThreshold`: Edge threshold to trigger exit (default: 0.08 / 8%)

### 2. Enhanced Orderbook Tracker (`src/model/orderbook_tracker.js`)

**New Methods**:

#### `calculateBidAskImbalance(orderbook)`
- Calculates bid/ask volume imbalance
- Returns: `{ imbalance, bidPercent, askPercent, hasBids, hasAsks, bidCount, askCount }`
- Critical for detecting "no bids on losing side" scenario

#### `calculateOrderbookCertainty(orderbookUp, orderbookDown)`
- Calculates how certain the orderbook is about the winner (0-1)
- Considers:
  - One side has NO bids → 95% certainty
  - One side has < 5% of volume → 80% certainty
  - Balanced orderbook → Lower certainty
- Returns: `{ certainty, winningDirection, reason, upImbalance, downImbalance }`

### 3. Enhanced Edge Calculation (`src/model/edge.js`)

**New Function**: `calculateMarketCertainty()`

Combines three critical factors:
1. **Orderbook Certainty** (50% weight): How one-sided the orderbook is
2. **Time Certainty** (30% weight): Exponential increase as time runs out
3. **Price Distance Certainty** (20% weight): How far price is from strike

**Near-End Penalties**:
- `< 2 minutes remaining`: 10x penalty (reduce edge by 90%)
- `< 5 minutes remaining`: 5x penalty (reduce edge by 80%)
- `< 10 minutes remaining`: 2x penalty (reduce edge by 50%)

**Complete Block**:
- If `certainty > 0.95` AND `time < 5%`: Block opposite trades completely

### 4. Enhanced Strategy Module (`src/bot/strategy.js`)

**New Flow**:
1. **FIRST**: Evaluate existing recommendations → HOLD/EXIT
2. **THEN**: Check if new recommendations needed
3. **OUTPUT**: Human-readable text with all recommendations

**Output Format**:
```
📊 EXISTING POSITIONS (2):
  1. Position #1 (UP): HOLD - Holding UP position: Edge 8.5% (held for 45s)
  2. Position #2 (DOWN): EXIT - Edge flipped: UP now has 12.3% edge, DOWN edge is -2.1%

✨ NEW RECOMMENDATIONS (1):
  1. NEW Position #3 (UP): BUY - Edge 10.2% - Model predicts higher probability than market (Edge: 10.2%)

⚠️  MARKET CERTAINTY: 85% - UP winning
   Market certainty: 85% (Orderbook: 90%, Time: 80%, Price: 70%)
   ⚠️  Less than 5 minutes remaining - 5x penalty applied | DOWN trades penalized (UP winning with 85% certainty)
```

### 5. Configuration Updates (`config/default.json`)

Added new thresholds:
```json
{
  "thresholds": {
    "minHoldTimeSeconds": 60,
    "edgeFlipThreshold": 0.08
  }
}
```

## Usage

### Basic Usage

```javascript
const { processEdge } = require('./src/bot/strategy');

const result = processEdge(prediction, marketOdds, {
  marketId: 'market-123',
  currentPrice: 65000,
  strikePrice: 64000,
  timeRemainingMs: 300000, // 5 minutes
  marketDurationMs: 900000, // 15 minutes
  orderbookUp: orderbookDataUp,
  orderbookDown: orderbookDataDown
});

// Human-readable output
console.log(result.text);

// Structured data
result.existingRecommendations.forEach(eval => {
  console.log(`Position ${eval.recommendation.id}: ${eval.action} - ${eval.reason}`);
});

result.newRecommendations.forEach(rec => {
  console.log(`New recommendation: ${rec.direction} at ${rec.entryPrice}`);
});
```

### Clearing Recommendations (when market expires)

```javascript
const { clearEdgeHistory } = require('./src/model/edge');

// Clear for specific market
clearEdgeHistory('market-123');

// Clear all markets
clearEdgeHistory();
```

## Key Improvements

### 1. Position Accountability

**Before**: Recommendations changed every iteration, no follow-up
**After**: 
- Each recommendation tracked until exited
- Explicit HOLD/EXIT actions every iteration
- Minimum hold time prevents flaky signals
- Clear accountability for every recommendation

### 2. Near-End Market Logic

**Before**: Some logic existed but not aggressive enough
**After**:
- Market certainty score combines orderbook, time, and price
- Exponential penalties as time runs out
- Complete block when certainty > 95% and time < 5%
- Detects "no bids on losing side" scenario

### 3. Human-Readable Output

**Before**: Structured JSON only
**After**: 
- Human-readable text format
- Clear separation of existing vs new recommendations
- Market certainty warnings
- Penalty explanations

## Testing

To test the improvements:

```bash
# Run Module 2 test with positions
node test_module2_with_positions.js

# Run full bot test
node test_run_bot.js
```

## Example Scenarios

### Scenario 1: Recommendation Made, Edge Flips

**Iteration 1**: 
- NEW Position #1 (UP): BUY - Edge 12% (recommended)

**Iteration 2** (30 seconds later):
- Position #1 (UP): HOLD - Holding UP position: Edge 8.5% (held for 30s / 60s minimum)

**Iteration 3** (90 seconds later, edge flipped):
- Position #1 (UP): EXIT - Edge flipped: DOWN now has 10.2% edge, UP edge is -1.5%

### Scenario 2: Near-End Market Block

**2 minutes remaining, UP at 95%, price above strike**:
- Market Certainty: 95% - UP winning
- 🚫 Market certainty 95% with < 5% time - DOWN trades blocked
- No DOWN recommendations allowed

### Scenario 3: Orderbook Consolidation

**5 minutes remaining, DOWN has no bids**:
- Market Certainty: 90% - UP winning
- Orderbook: DOWN has NO bids (0 bids), UP has 15 bids - UP strongly favored
- ⚠️ Less than 5 minutes remaining - 5x penalty applied | DOWN trades penalized

## Configuration Tuning

Adjust these values in `config/default.json`:

- `minHoldTimeSeconds`: Increase for more stable signals (default: 60)
- `edgeFlipThreshold`: Increase to require stronger flip to exit (default: 0.08)
- `minEdge`: Minimum edge to suggest new position (default: 0.05)

## Next Steps

1. Monitor recommendation accuracy and exit timing
2. Tune penalty multipliers based on backtesting
3. Adjust certainty thresholds if needed
4. Consider adding PnL tracking for recommendations







