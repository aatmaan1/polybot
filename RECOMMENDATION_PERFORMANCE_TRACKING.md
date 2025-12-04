# Recommendation Performance Tracking

## Overview

Every recommended trade is now tracked with hypothetical P&L. The system shows what would have happened if you took each recommendation with $1, providing full accountability for every suggestion.

## Features

### 1. Historical Record
- Each recommendation is recorded with:
  - Entry timestamp
  - Entry odds (market odds when recommended)
  - Direction (UP/DOWN)
  - Reason for recommendation

### 2. Real-Time Performance Tracking
- **Current Value**: Calculated from current market odds
- **P&L**: Profit/Loss in dollars and percentage
- **Odds Change**: How much odds have moved since entry
- **Time Held**: How long the position has been open

### 3. Performance Calculation

For each recommendation with $1 bet:
- **Position Size**: `$1 / entry_odds` (shares)
- **Current Value**: 
  - UP position: `shares * current_UP_odds`
  - DOWN position: `shares * current_DOWN_odds`
- **P&L**: `current_value - $1`
- **P&L %**: `(current_value - $1) / $1 * 100`

### 4. Exit Tracking
- When recommendation is exited, final P&L is recorded
- Exit reason is stored
- Performance record marked as 'EXITED'

## Output Format

### Existing Positions
```
📊 EXISTING POSITIONS (2):
  1. 📈 Position #1 (UP): Entry 65.0% → Current 72.5% (+11.5%) | P&L: 🟢 +$0.115 (+11.5%) | Held: 2m 15s
     Action: HOLD - Holding UP position: Edge 8.5% (held for 135s)
  
  2. 📉 Position #2 (DOWN): Entry 35.0% → Current 28.0% (+20.0%) | P&L: 🟢 +$0.200 (+20.0%) | Held: 1m 30s
     Action: EXIT - Edge flipped: UP now has 12.3% edge, DOWN edge is -2.1%
```

### Performance Summary
```
💰 PERFORMANCE TRACKING (5 total, 2 active):
   Active P&L: 🟢 $0.315 (+15.8% avg)
   Exited P&L: 🟢 $0.450 (+15.0% avg)
   Win Rate: 80.0% (4W / 1L)
   Total P&L: 🟢 $0.765
```

## Example Scenario

**Recommendation Made**:
- Position #3 (UP) recommended at 60% odds
- Entry: $1 bet → 1.667 shares
- Entry odds: 60%

**5 Minutes Later**:
- Current odds: 75%
- Current value: 1.667 * 0.75 = $1.25
- P&L: +$0.25 (+25%)
- Display: `📈 Position #3 (UP): Entry 60.0% → Current 75.0% (+25.0%) | P&L: 🟢 +$0.250 (+25.0%) | Held: 5m 0s`

**Exit**:
- Exited at 80% odds
- Final value: 1.667 * 0.80 = $1.33
- Final P&L: +$0.33 (+33%)
- Status: EXITED

## Key Benefits

1. **Full Accountability**: Every recommendation tracked from start to finish
2. **Real-Time Performance**: See how each position is performing right now
3. **Historical Analysis**: Track win rate, average P&L, total performance
4. **Decision Support**: See which recommendations are profitable before taking them
5. **Learning**: Understand which types of recommendations perform best

## Technical Details

### Performance Tracker (`src/model/recommendation_performance.js`)

**Key Methods**:
- `recordRecommendation()`: Record new recommendation with entry odds
- `updatePerformance()`: Update P&L based on current odds
- `exitRecommendation()`: Mark as exited with final P&L
- `getMarketSummary()`: Get aggregate statistics
- `formatPerformance()`: Human-readable performance text

### Integration

Performance tracking is automatically integrated into:
- `src/bot/strategy.js`: Records and updates performance for all recommendations
- `src/model/edge.js`: Clears performance when markets expire

## Usage

Performance tracking happens automatically. Every iteration:
1. Existing recommendations are updated with current odds
2. New recommendations are recorded with entry odds
3. Performance summary is displayed
4. Exited recommendations show final P&L

## Performance Metrics

- **Total P&L**: Sum of all recommendations (active + exited)
- **Active P&L**: Current unrealized P&L for open positions
- **Exited P&L**: Realized P&L for closed positions
- **Win Rate**: Percentage of profitable recommendations
- **Average P&L**: Average profit/loss per recommendation

## Notes

- All calculations assume $1 bet size (hypothetical)
- P&L is calculated based on current market odds (not final outcome)
- Performance is reset when market expires
- Exited positions show final P&L at exit time







