# Module 4: Trading Rules Configuration

## Overview

This document describes the trading rules and constraints for Module 4 (Trading Bot). All rules are configurable via `config/default.json` and accessible through `src/bot/trading_rules.js`.

## Trading Rules

### Rule #1: Bet Size
**Fixed bet size per trade**

- **Default:** $5 USD
- **Config Key:** `trading.betSize`
- **Usage:** Every trade will use exactly this amount
- **Example:** If betSize = 5, each trade will be $5

```javascript
const { getBetSize } = require('./src/bot/trading_rules');
const betSize = getBetSize(); // Returns 5
```

### Rule #2: Maximum Positions Per Market
**Maximum number of BUY_UP or BUY_DOWN positions allowed per market**

- **Default:** 3 positions
- **Config Key:** `trading.maxPositionsPerMarket`
- **Usage:** Limits how many times the bot can enter a position in the same market
- **Example:** If maxPositionsPerMarket = 3, bot can take up to 3 BUY_UP positions and 3 BUY_DOWN positions in the same market

```javascript
const { getMaxPositionsPerMarket } = require('./src/bot/trading_rules');
const maxPositions = getMaxPositionsPerMarket(); // Returns 3
```

### Rule #3: Stop Loss Threshold
**Minimum percentage of initial bet value before considering stop loss**

- **Default:** 25% (0.25)
- **Config Key:** `trading.stopLossThreshold`
- **Usage:** Position must lose at least this percentage before stop loss logic activates
- **Example:** If stopLossThreshold = 0.25 and initial bet = $5, stop loss activates when position value drops to $3.75 or below (25% loss)

```javascript
const { getStopLossThreshold, hasReachedStopLoss } = require('./src/bot/trading_rules');
const threshold = getStopLossThreshold(); // Returns 0.25

// Check if position has reached stop loss
const initialBet = 5;
const currentValue = 3.5; // $3.50 (30% loss)
const shouldStopLoss = hasReachedStopLoss(initialBet, currentValue); // Returns true
```

### Rule #4: Take Profit Threshold
**Minimum percentage of initial bet value before considering taking profit**

- **Default:** 25% (0.25)
- **Config Key:** `trading.takeProfitThreshold`
- **Usage:** Position must gain at least this percentage before take profit logic activates
- **Example:** If takeProfitThreshold = 0.25 and initial bet = $5, take profit activates when position value reaches $6.25 or above (25% gain)

```javascript
const { getTakeProfitThreshold, hasReachedTakeProfit } = require('./src/bot/trading_rules');
const threshold = getTakeProfitThreshold(); // Returns 0.25

// Check if position has reached take profit
const initialBet = 5;
const currentValue = 6.5; // $6.50 (30% gain)
const shouldTakeProfit = hasReachedTakeProfit(initialBet, currentValue); // Returns true
```

## Configuration File

All rules are stored in `config/default.json`:

```json
{
  "trading": {
    "betSize": 5,
    "maxPositionsPerMarket": 3,
    "stopLossThreshold": 0.25,
    "takeProfitThreshold": 0.25
  }
}
```

## Usage Examples

### Get All Rules
```javascript
const { getAllTradingRules } = require('./src/bot/trading_rules');
const rules = getAllTradingRules();
// Returns: { betSize: 5, maxPositionsPerMarket: 3, stopLossThreshold: 0.25, takeProfitThreshold: 0.25 }
```

### Calculate Stop Loss Price
```javascript
const { calculateStopLossPrice } = require('./src/bot/trading_rules');

// For UP position entered at 0.60 (60% probability)
const stopLossPrice = calculateStopLossPrice(0.60, 5, 'UP');
// Returns: 0.35 (entry - 25% threshold)

// For DOWN position entered at 0.40 (40% probability)
const stopLossPrice = calculateStopLossPrice(0.40, 5, 'DOWN');
// Returns: 0.65 (entry + 25% threshold)
```

### Calculate Take Profit Price
```javascript
const { calculateTakeProfitPrice } = require('./src/bot/trading_rules');

// For UP position entered at 0.60 (60% probability)
const takeProfitPrice = calculateTakeProfitPrice(0.60, 5, 'UP');
// Returns: 0.85 (entry + 25% threshold, capped at 1.0)

// For DOWN position entered at 0.40 (40% probability)
const takeProfitPrice = calculateTakeProfitPrice(0.40, 5, 'DOWN');
// Returns: 0.15 (entry - 25% threshold, capped at 0.0)
```

## Integration with Module 4

These rules will be used by:
- **Executor** (`src/bot/executor.js`) - To determine bet size and position limits
- **Risk Manager** (`src/bot/risk.js`) - To check position limits and manage risk
- **Strategy** (`src/bot/strategy.js`) - To determine when to enter/exit positions

## Future Enhancements

Additional rules that can be added:
- Maximum daily loss limit
- Maximum daily profit target
- Cooldown between trades
- Position sizing based on edge strength
- Trailing stop loss
- Partial profit taking

