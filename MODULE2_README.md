# Module 2: Analysis Model

## Overview

Module 2 is the **Analysis Model** that converts raw BTC data into a probability that BTC ends "UP" in the next 15 minutes. It combines inputs from:

- **Module 1**: Live BTC data (trades, candles, orderbook)
- **Module 3**: Polymarket odds (market probability)

## Architecture

Module 2 consists of three main components:

### 1. Feature Extraction (`src/model/features.js`)

Takes data from `state.js` (Module 1) and computes features:

- **Momentum** (short/medium/slow horizon) - Multi-timeframe momentum analysis
- **Volume Imbalance** - Buy vs sell volume from recent trades
- **Orderbook Imbalance** - Bid vs ask pressure from orderbook
- **Volatility** - Price volatility across multiple timeframes
- **Support/Resistance** - Price levels and distance to key S/R zones
- **VWAP** - Volume-weighted average price and price position relative to VWAP

**Output**: Feature object with all computed indicators

### 2. Prediction Model (`src/model/prediction.js`)

Combines features into final probability:

```javascript
{
  pUp: number;   // Model's probability BTC ends higher in 15 mins (0-1)
  pDown: number; // Usually 1 - pUp
  features: object; // Raw features for debugging
  timestamp: number;
}
```

**Logic**:
- Starts at neutral (50/50)
- Applies weighted signals from multiple timeframes (1m, 15m, 1h, 4h, 1d)
- Short-term signals (1m) have highest weight
- Medium-term (15m, 1h) provide confirmation
- Long-term (4h, 1d) provide context
- Volatility penalty reduces confidence in high volatility
- Conflict detection reduces confidence when timeframes disagree

### 3. Edge Calculation (`src/model/edge.js`)

Takes prediction and Polymarket odds, computes edge:

```javascript
{
  edgeUp: number;      // pUp - pmUp (our edge for UP)
  edgeDown: number;    // (1 - pUp) - (1 - pmUp) (our edge for DOWN)
  action: "BUY_UP" | "BUY_DOWN" | "NO_TRADE";
  reason: string;
  pUp: number;
  pmUp: number;
  timestamp: number;
}
```

**Action Logic**:
- `BUY_UP`: If `edgeUp > 0.10` (10% edge)
- `BUY_DOWN`: If `edgeDown > 0.10` (10% edge)
- `NO_TRADE`: Otherwise (edge too small or market/model agree)

## Running the Sandbox Test

The sandbox test (`test_module2.js`) demonstrates Module 2 in action:

```bash
node test_module2.js
```

### What the Sandbox Does

1. **Initializes Module 1**: Fetches historical BTC data and connects WebSocket
2. **Initializes Module 3**: Finds current BTC-15m Polymarket market
3. **Runs Analysis Loop**: Every 5 seconds:
   - Extracts features from live BTC data
   - Generates prediction (pUp/pDown)
   - Fetches Polymarket odds (pmUp)
   - Calculates edge
   - Displays comprehensive analysis

### Output Display

The sandbox shows:

- **Module 1 Status**: Current BTC price, trades, candles, orderbook
- **Module 3 Status**: Current Polymarket market info
- **Feature Extraction**: Momentum, orderbook imbalance, volume imbalance, S/R levels, volatility
- **Model Prediction**: Visual probability bars showing pUp vs pDown
- **Market Odds**: Visual probability bars showing pmUp vs pmDown
- **Edge Calculation**: Edge comparison and action recommendation

### Example Output

```
┌─ MODULE 2.1: Feature Extraction ──────────────────────────────────────┐
│ Momentum (1m):
│   Fast:   0.25%
│   Medium: 0.15%
│   Slow:   0.08%
│ Orderbook Imbalance: 5.23% (bullish)
│ Volume Imbalance: 3.45% (buy pressure)
│ Support/Resistance:
│   Support: $42,500.00 (0.5% away)
│   ⚠ Near Support (bounce potential)
│ Volatility (1m): 0.0123%
│ Price vs VWAP: 0.15%

┌─ MODULE 2.2: Prediction Model ────────────────────────────────────────┐
│ Model Probability:
│   UP:   58.5% ████████████████████████████████░░░░░░░░
│   DOWN: 41.5% █████████████████████░░░░░░░░░░░░░░░░░░░
│
│ Model says: BTC will GO UP in next 15 minutes

┌─ MODULE 3: Polymarket Market Odds ──────────────────────────────────┐
│ Market Probability:
│   UP:   52.0% ████████████████████████░░░░░░░░░░░░░░░░
│   DOWN: 48.0% ████████████████████░░░░░░░░░░░░░░░░░░░░
│
│ Market says: BTC will GO UP in next 15 minutes

┌─ MODULE 2.3: Edge Calculation ────────────────────────────────────────┐
│ Model Probability (pUp):    58.5%
│ Market Probability (pmUp):  52.0%
│
│ Edge UP:   +6.5% (Model higher than market)
│ Edge DOWN: -6.5% (Model lower than market)
│
│ Action: BUY_UP
│ Reason: Edge +6.5% - Model predicts higher probability than market
│
│ Comparison:
│   Model is 6.5% MORE bullish than market
```

## Integration with Other Modules

### Module 1 → Module 2
- `state.js` provides: trades, candles (all timeframes), orderbook
- Module 2 reads from `state.js` via `extractFeatures()`

### Module 3 → Module 2
- Polymarket provides: `pmUp` (market probability)
- Module 2 uses `pmUp` in `calculateEdge(pUp, pmUp)`

### Module 2 → Module 4 (Execution)
- Edge calculation provides: `action`, `edgeUp`, `edgeDown`
- Module 4 uses this to execute trades

## Key Files

- `src/model/features.js` - Feature extraction
- `src/model/prediction.js` - Probability prediction
- `src/model/edge.js` - Edge calculation
- `src/model/indicators.js` - Technical indicators (momentum, volatility, VWAP)
- `test_module2.js` - Sandbox test script

## Model Characteristics

- **Statistical/Rules-Based**: No offline ML training required
- **Multi-Timeframe**: Uses 1m, 15m, 1h, 4h, 1d, 1w, 1M data
- **Real-Time**: Updates every 5 seconds with live data
- **Confidence Bounds**: Never 100% certain (clamped to 0.1-0.9)
- **Conflict Detection**: Reduces confidence when timeframes disagree
- **Volatility Adjustment**: Reduces confidence in high volatility

## Next Steps

After verifying Module 2 works correctly:

1. **Tune Parameters**: Adjust weights, thresholds, and signal combinations
2. **Backtest**: Test historical performance
3. **Integrate**: Connect to Module 4 (execution) for live trading
4. **Monitor**: Track prediction accuracy and edge capture

