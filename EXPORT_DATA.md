# Export Recommendation Data

This guide explains how to export all recommendation data to a single CSV file for analysis.

## Quick Export

### Export All Data
```bash
npm run export
```

This will:
- Combine all daily CSV files into one
- Save to `logs/exports/all_recommendations_YYYY-MM-DD.csv`
- Show you the file path for download

### Export Date Range
```bash
# Export specific date range
npm run export 2025-11-28 2025-11-30

# Export from a specific date onwards
npm run export 2025-11-28
```

## Interactive Mode

Run without arguments for interactive prompts:
```bash
npm run export
```

You'll be asked:
1. Export all data? (y/n)
2. Or enter date range (YYYY-MM-DD YYYY-MM-DD)
3. Or specify start/end dates separately

## Programmatic Usage

You can also export programmatically:

```javascript
const recommendationLogger = require('./src/model/recommendation_logger');

// Export all data
const filePath = recommendationLogger.exportToCSV();

// Export date range
const filePath = recommendationLogger.exportToCSV('2025-11-28', '2025-11-30');

// Custom output path
const filePath = recommendationLogger.exportToCSV(null, null, 'my_export.csv');
```

## Output Location

All exported files are saved to:
```
logs/exports/
```

Files are named:
- `all_recommendations_YYYY-MM-DD.csv` (all data)
- `all_recommendations_from_YYYY-MM-DD_YYYY-MM-DD.csv` (date range)
- `all_recommendations_YYYY-MM-DD_to_YYYY-MM-DD_YYYY-MM-DD.csv` (specific range)

## CSV Format

The exported CSV includes all columns from the daily logs:
- `trading_mode` - PAPER or REAL
- `recommendation_id` - Unique ID
- `direction` - UP or DOWN
- `entry_timestamp`, `exit_timestamp`
- `entry_odds`, `exit_odds`
- `final_pnl`, `final_pnl_percent`
- `max_pnl`, `min_pnl`
- `hold_duration_seconds`
- All market context and analysis data

## Use Cases

1. **Excel Analysis**: Open in Excel/Google Sheets for pivot tables and charts
2. **Python/R Analysis**: Import for statistical analysis and ML model training
3. **Backup**: Keep a snapshot of all trading data
4. **Sharing**: Share performance data with team/investors
5. **Compliance**: Export for record-keeping requirements

## Tips

- Large exports may take a few seconds to process
- The CSV includes headers, so it's ready to open in Excel
- All dates are in ISO format (YYYY-MM-DD)
- Trading mode is included for filtering paper vs real trades




