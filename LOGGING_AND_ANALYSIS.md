# Recommendation Logging and Analysis

## Overview

All recommendations and their P&L performance are automatically logged to files for analysis. This data can be used to:
- Train ML models to improve the algorithm
- Analyze which types of recommendations perform best
- Identify patterns in winning vs losing trades
- Optimize thresholds and parameters

## Log Files Location

All logs are stored in: `logs/recommendations/`

### File Formats

**JSONL (JSON Lines)** - `recommendations_YYYY-MM-DD.jsonl`
- One JSON object per line
- Easy to parse programmatically
- Contains full structured data

**CSV** - `recommendations_YYYY-MM-DD.csv`
- Easy to open in Excel
- Good for quick analysis
- Can be imported into Python/R for ML

## Logged Data Fields

### Recommendation Data
- `recommendation_id`: Unique ID
- `direction`: UP or DOWN
- `entry_timestamp`: When recommendation was made
- `entry_odds`: Market odds at entry
- `entry_price_btc`: BTC price at entry
- `entry_reason`: Why recommendation was made
- `status`: ACTIVE, EXITED, EXPIRED

### Performance Data
- `exit_timestamp`: When position was exited
- `exit_odds`: Market odds at exit
- `exit_reason`: Why position was exited
- `final_pnl`: Final profit/loss in USD
- `final_pnl_percent`: Final P&L as percentage
- `hold_duration_seconds`: How long position was held

### Market Context
- `market_id`: Polymarket condition ID
- `market_slug`: Market URL slug
- `market_timeframe`: 15m, 1h, 4h, daily
- `strike_price`: Strike price for the market
- `time_remaining_ms`: Time remaining when recommendation made
- `market_duration_ms`: Total market duration

### Analysis Context
- `model_pUp`: Model's predicted probability
- `market_pmUp`: Market's implied probability
- `fair_value_up`: Calculated fair value odds
- `mispricing_up`: Mispricing detected for UP
- `mispricing_down`: Mispricing detected for DOWN
- `edge_up`: Calculated edge for UP
- `edge_down`: Calculated edge for DOWN
- `market_certainty`: Market certainty score
- `orderbook_consolidation`: Orderbook consolidation strength
- `volatility`: Estimated volatility
- `price_position_factor`: Price position factor
- `time_factor`: Time factor
- `consolidation_factor`: Consolidation factor

## Analyzing Logs

### Quick Analysis Script

```bash
npm run analyze
```

Or with date range:
```bash
node scripts/analyze_recommendations.js 2025-11-28 2025-11-29
```

**Output includes:**
- Total recommendations and exits
- Overall P&L and win rate
- Performance by direction (UP vs DOWN)
- Top 5 best performing recommendations
- Top 5 worst performing recommendations

### Manual Analysis

**Using Python:**
```python
import json
import pandas as pd

# Read JSONL file
entries = []
with open('logs/recommendations/recommendations_2025-11-28.jsonl', 'r') as f:
    for line in f:
        entries.append(json.loads(line))

# Convert to DataFrame
df = pd.DataFrame(entries)

# Analyze
print(df.groupby('recommendation.direction')['performance.finalPnL'].mean())
print(df['performance.finalPnL'].describe())
```

**Using CSV in Excel:**
1. Open `logs/recommendations/recommendations_YYYY-MM-DD.csv` in Excel
2. Use pivot tables to analyze by direction, timeframe, etc.
3. Create charts to visualize performance

### Example Analysis Queries

**Win rate by direction:**
```python
exited = df[df['performance.status'].isin(['EXITED', 'EXPIRED'])]
win_rate_up = (exited[exited['recommendation.direction'] == 'UP']['performance.finalPnL'] > 0).mean()
win_rate_down = (exited[exited['recommendation.direction'] == 'DOWN']['performance.finalPnL'] > 0).mean()
```

**Average P&L by mispricing threshold:**
```python
exited['mispricing_bucket'] = pd.cut(exited['context.mispricingUp'], bins=[0, 0.05, 0.10, 0.15, 1.0])
exited.groupby('mispricing_bucket')['performance.finalPnL'].mean()
```

**Performance by market certainty:**
```python
exited['certainty_bucket'] = pd.cut(exited['context.marketCertainty'], bins=[0, 0.5, 0.7, 0.9, 1.0])
exited.groupby('certainty_bucket')['performance.finalPnL'].mean()
```

## Using Logs for Model Training

### Feature Engineering

Use logged features to train models:
- `mispricing_up`, `mispricing_down`: Target features
- `fair_value_up`: Predicted fair value
- `market_certainty`: Market confidence
- `volatility`: Market volatility
- `time_factor`: Time remaining factor
- `price_position_factor`: Price position factor

### Target Variable

- `final_pnl`: Continuous target (regression)
- `final_pnl > 0`: Binary target (classification)
- `final_pnl_percent`: Percentage return

### Example Training Script

```python
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.model_selection import train_test_split

# Load data
df = pd.read_csv('logs/recommendations/recommendations_2025-11-28.csv')

# Filter to exited trades
exited = df[df['status'] == 'EXITED']

# Features
features = [
    'mispricing_up', 'mispricing_down',
    'fair_value_up', 'market_certainty',
    'volatility', 'time_factor',
    'price_position_factor', 'edge_up', 'edge_down'
]

# Target
target = 'final_pnl'

# Prepare data
X = exited[features].fillna(0)
y = exited[target]

# Train model
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2)
model = RandomForestRegressor()
model.fit(X_train, y_train)

# Evaluate
score = model.score(X_test, y_test)
print(f'R² Score: {score}')
```

## Log File Management

### Automatic Cleanup

Logs are kept indefinitely. To manage disk space:

**Delete old logs:**
```bash
# Delete logs older than 30 days
find logs/recommendations -name "recommendations_*.jsonl" -mtime +30 -delete
find logs/recommendations -name "recommendations_*.csv" -mtime +30 -delete
```

**Archive logs:**
```bash
# Archive logs older than 7 days
find logs/recommendations -name "recommendations_*.jsonl" -mtime +7 -exec gzip {} \;
```

### Log Rotation

Logs are created daily. Each day gets:
- `recommendations_YYYY-MM-DD.jsonl`
- `recommendations_YYYY-MM-DD.csv`

## Best Practices

1. **Regular Analysis**: Review logs weekly to identify patterns
2. **Feature Tracking**: Monitor which features correlate with success
3. **Threshold Optimization**: Use logs to optimize `minEdge`, `minHoldTimeSeconds`, etc.
4. **Model Retraining**: Retrain models monthly with new data
5. **Backup**: Regularly backup log files

## Troubleshooting

**Issue: Logs directory not created**
- Solution: The logger creates it automatically on first run

**Issue: CSV file corrupted**
- Solution: Delete the CSV file, it will be recreated with headers

**Issue: Too many log entries**
- Solution: Only final exits are logged (not every update). This is intentional to keep file sizes manageable.

## Next Steps

1. Run the bot to generate logs
2. Use `npm run analyze` to see summary statistics
3. Export CSV files for detailed analysis
4. Train ML models using logged features
5. Optimize algorithm parameters based on results







