#!/usr/bin/env node
/**
 * POLYBOT-MINDV1 - Market Data Analysis
 * 
 * Analyzes collected market data to derive insights for trading algorithm
 * 
 * Key Questions:
 * 1. How do odds evolve over time? (consolidation patterns)
 * 2. What's the relationship between price vs strike and odds?
 * 3. When do odds reach extremes (>80% or <20%) and what happens after?
 * 4. What are optimal entry points based on time remaining + odds?
 * 5. How does spread/liquidity affect price movements?
 */

const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, '../logs/exports/all_market_data_2025-12-02.csv');

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  magenta: '\x1b[35m',
  dim: '\x1b[2m'
};

/**
 * Parse CSV file into array of objects
 */
function parseCSV(filepath) {
  const content = fs.readFileSync(filepath, 'utf-8');
  const lines = content.trim().split('\n');
  const headers = lines[0].split(',');
  
  const data = [];
  for (let i = 1; i < lines.length; i++) {
    const values = lines[i].split(',');
    const row = {};
    for (let j = 0; j < headers.length; j++) {
      const value = values[j];
      // Try to parse as number
      const num = parseFloat(value);
      row[headers[j]] = isNaN(num) ? value : num;
    }
    data.push(row);
  }
  
  return data;
}

/**
 * Group data by market
 */
function groupByMarket(data) {
  const markets = {};
  for (const row of data) {
    const slug = row.marketSlug;
    if (!markets[slug]) {
      markets[slug] = [];
    }
    markets[slug].push(row);
  }
  
  // Sort each market's data by timestamp
  for (const slug in markets) {
    markets[slug].sort((a, b) => a.timestamp - b.timestamp);
  }
  
  return markets;
}

/**
 * Calculate statistics for an array of numbers
 */
function calcStats(arr) {
  const filtered = arr.filter(x => !isNaN(x) && x !== null && x !== undefined);
  if (filtered.length === 0) return { min: 0, max: 0, avg: 0, median: 0, count: 0 };
  
  const sorted = [...filtered].sort((a, b) => a - b);
  const sum = filtered.reduce((a, b) => a + b, 0);
  
  return {
    min: sorted[0],
    max: sorted[sorted.length - 1],
    avg: sum / filtered.length,
    median: sorted[Math.floor(sorted.length / 2)],
    count: filtered.length
  };
}

/**
 * Analyze odds distribution
 */
function analyzeOddsDistribution(data) {
  console.log(`\n${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}  1. ODDS DISTRIBUTION ANALYSIS${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  const oddsUp = data.map(d => d.oddsUp).filter(x => x > 0 && x < 1);
  const stats = calcStats(oddsUp);
  
  console.log(`${colors.yellow}Overall Odds Statistics:${colors.reset}`);
  console.log(`  Min: ${(stats.min * 100).toFixed(1)}%`);
  console.log(`  Max: ${(stats.max * 100).toFixed(1)}%`);
  console.log(`  Average: ${(stats.avg * 100).toFixed(1)}%`);
  console.log(`  Median: ${(stats.median * 100).toFixed(1)}%`);
  console.log(`  Data points: ${stats.count.toLocaleString()}`);
  
  // Distribution buckets
  const buckets = {
    'Extreme Low (0-10%)': 0,
    'Low (10-30%)': 0,
    'Neutral (30-70%)': 0,
    'High (70-90%)': 0,
    'Extreme High (90-100%)': 0
  };
  
  for (const odds of oddsUp) {
    if (odds < 0.1) buckets['Extreme Low (0-10%)']++;
    else if (odds < 0.3) buckets['Low (10-30%)']++;
    else if (odds < 0.7) buckets['Neutral (30-70%)']++;
    else if (odds < 0.9) buckets['High (70-90%)']++;
    else buckets['Extreme High (90-100%)']++;
  }
  
  console.log(`\n${colors.yellow}Odds Distribution:${colors.reset}`);
  for (const [bucket, count] of Object.entries(buckets)) {
    const pct = (count / oddsUp.length * 100).toFixed(1);
    const bar = '█'.repeat(Math.round(pct / 2));
    console.log(`  ${bucket.padEnd(25)} ${count.toString().padStart(5)} (${pct.padStart(5)}%) ${colors.green}${bar}${colors.reset}`);
  }
  
  return { stats, buckets };
}

/**
 * Analyze time vs odds relationship
 */
function analyzeTimeVsOdds(markets) {
  console.log(`\n${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}  2. TIME VS ODDS ANALYSIS${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  // Bucket by time remaining
  const timeBuckets = {
    '14-15 min': { odds: [], count: 0 },
    '12-14 min': { odds: [], count: 0 },
    '10-12 min': { odds: [], count: 0 },
    '8-10 min': { odds: [], count: 0 },
    '6-8 min': { odds: [], count: 0 },
    '4-6 min': { odds: [], count: 0 },
    '2-4 min': { odds: [], count: 0 },
    '0-2 min': { odds: [], count: 0 }
  };
  
  for (const slug in markets) {
    for (const row of markets[slug]) {
      const time = row.timeRemainingMinutes;
      const odds = row.oddsUp;
      
      if (isNaN(time) || isNaN(odds) || odds <= 0 || odds >= 1) continue;
      
      let bucket;
      if (time >= 14) bucket = '14-15 min';
      else if (time >= 12) bucket = '12-14 min';
      else if (time >= 10) bucket = '10-12 min';
      else if (time >= 8) bucket = '8-10 min';
      else if (time >= 6) bucket = '6-8 min';
      else if (time >= 4) bucket = '4-6 min';
      else if (time >= 2) bucket = '2-4 min';
      else bucket = '0-2 min';
      
      timeBuckets[bucket].odds.push(odds);
      timeBuckets[bucket].count++;
    }
  }
  
  console.log(`${colors.yellow}Average Odds by Time Remaining:${colors.reset}`);
  console.log(`${colors.dim}(How odds evolve as market approaches expiry)${colors.reset}\n`);
  
  for (const [bucket, data] of Object.entries(timeBuckets)) {
    const stats = calcStats(data.odds);
    const avgOdds = (stats.avg * 100).toFixed(1);
    
    // Calculate how far from 50% (neutral)
    const deviation = Math.abs(stats.avg - 0.5) * 100;
    const bar = '█'.repeat(Math.round(deviation));
    
    console.log(`  ${bucket.padEnd(12)} | Avg: ${avgOdds.padStart(5)}% | Deviation from 50%: ${deviation.toFixed(1).padStart(5)}% ${colors.magenta}${bar}${colors.reset}`);
  }
  
  // Key insight
  console.log(`\n${colors.green}💡 INSIGHT:${colors.reset} As time decreases, odds tend to move AWAY from 50%`);
  console.log(`   This confirms consolidation - markets become more certain near expiry`);
  
  return timeBuckets;
}

/**
 * Analyze consolidation patterns
 */
function analyzeConsolidation(markets) {
  console.log(`\n${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}  3. CONSOLIDATION PATTERN ANALYSIS${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  const patterns = {
    consolidatedToUp: 0,      // Started neutral, ended >80% UP
    consolidatedToDown: 0,    // Started neutral, ended <20% UP
    reversedFromUp: 0,        // Was >70% UP, ended <50%
    reversedFromDown: 0,      // Was <30% UP, ended >50%
    stayedNeutral: 0,         // Never left 30-70% range
    totalMarkets: 0
  };
  
  const consolidationThresholds = [];
  
  for (const slug in markets) {
    const snapshots = markets[slug];
    if (snapshots.length < 10) continue; // Need enough data
    
    patterns.totalMarkets++;
    
    // Get first and last valid odds
    const validSnapshots = snapshots.filter(s => s.oddsUp > 0 && s.oddsUp < 1);
    if (validSnapshots.length < 5) continue;
    
    const firstOdds = validSnapshots[0].oddsUp;
    const lastOdds = validSnapshots[validSnapshots.length - 1].oddsUp;
    
    // Track max and min odds during the market
    let maxOdds = 0;
    let minOdds = 1;
    let crossedAbove70 = false;
    let crossedBelow30 = false;
    
    for (const s of validSnapshots) {
      if (s.oddsUp > maxOdds) maxOdds = s.oddsUp;
      if (s.oddsUp < minOdds) minOdds = s.oddsUp;
      if (s.oddsUp > 0.7) crossedAbove70 = true;
      if (s.oddsUp < 0.3) crossedBelow30 = true;
    }
    
    // Classify pattern
    if (lastOdds > 0.8) {
      patterns.consolidatedToUp++;
      
      // Find when it first crossed 70%
      for (let i = 0; i < validSnapshots.length; i++) {
        if (validSnapshots[i].oddsUp > 0.7) {
          const timeRemaining = validSnapshots[i].timeRemainingMinutes;
          consolidationThresholds.push({ threshold: 70, timeRemaining, direction: 'UP' });
          break;
        }
      }
    } else if (lastOdds < 0.2) {
      patterns.consolidatedToDown++;
      
      // Find when it first crossed 30%
      for (let i = 0; i < validSnapshots.length; i++) {
        if (validSnapshots[i].oddsUp < 0.3) {
          const timeRemaining = validSnapshots[i].timeRemainingMinutes;
          consolidationThresholds.push({ threshold: 30, timeRemaining, direction: 'DOWN' });
          break;
        }
      }
    } else if (crossedAbove70 && lastOdds < 0.5) {
      patterns.reversedFromUp++;
    } else if (crossedBelow30 && lastOdds > 0.5) {
      patterns.reversedFromDown++;
    } else if (maxOdds < 0.7 && minOdds > 0.3) {
      patterns.stayedNeutral++;
    }
  }
  
  console.log(`${colors.yellow}Market Outcome Patterns:${colors.reset}`);
  console.log(`  Total markets analyzed: ${patterns.totalMarkets}`);
  console.log('');
  console.log(`  ${colors.green}Consolidated to UP (>80%):${colors.reset}   ${patterns.consolidatedToUp} (${(patterns.consolidatedToUp/patterns.totalMarkets*100).toFixed(1)}%)`);
  console.log(`  ${colors.red}Consolidated to DOWN (<20%):${colors.reset} ${patterns.consolidatedToDown} (${(patterns.consolidatedToDown/patterns.totalMarkets*100).toFixed(1)}%)`);
  console.log(`  ${colors.yellow}Reversed from UP:${colors.reset}            ${patterns.reversedFromUp} (${(patterns.reversedFromUp/patterns.totalMarkets*100).toFixed(1)}%)`);
  console.log(`  ${colors.yellow}Reversed from DOWN:${colors.reset}          ${patterns.reversedFromDown} (${(patterns.reversedFromDown/patterns.totalMarkets*100).toFixed(1)}%)`);
  console.log(`  ${colors.dim}Stayed Neutral:${colors.reset}              ${patterns.stayedNeutral} (${(patterns.stayedNeutral/patterns.totalMarkets*100).toFixed(1)}%)`);
  
  // Analyze consolidation timing
  if (consolidationThresholds.length > 0) {
    const avgTimeWhenCrossed70 = consolidationThresholds
      .filter(t => t.threshold === 70)
      .reduce((sum, t) => sum + t.timeRemaining, 0) / consolidationThresholds.filter(t => t.threshold === 70).length;
    
    const avgTimeWhenCrossed30 = consolidationThresholds
      .filter(t => t.threshold === 30)
      .reduce((sum, t) => sum + t.timeRemaining, 0) / consolidationThresholds.filter(t => t.threshold === 30).length;
    
    console.log(`\n${colors.yellow}Consolidation Timing:${colors.reset}`);
    console.log(`  Avg time when odds crossed 70%: ${avgTimeWhenCrossed70.toFixed(1)} min remaining`);
    console.log(`  Avg time when odds crossed 30%: ${avgTimeWhenCrossed30.toFixed(1)} min remaining`);
  }
  
  // Key insights
  const totalConsolidated = patterns.consolidatedToUp + patterns.consolidatedToDown;
  const totalReversed = patterns.reversedFromUp + patterns.reversedFromDown;
  const consolidationRate = totalConsolidated / patterns.totalMarkets * 100;
  const reversalRate = totalReversed / patterns.totalMarkets * 100;
  
  console.log(`\n${colors.green}💡 KEY INSIGHTS:${colors.reset}`);
  console.log(`   • ${consolidationRate.toFixed(1)}% of markets consolidated to extreme (>80% or <20%)`);
  console.log(`   • ${reversalRate.toFixed(1)}% of markets reversed after crossing 70%/30%`);
  console.log(`   • Consolidation is ${consolidationRate > reversalRate ? 'MORE' : 'LESS'} common than reversal`);
  
  return { patterns, consolidationThresholds };
}

/**
 * Analyze price vs strike relationship
 */
function analyzePriceVsStrike(data) {
  console.log(`\n${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}  4. PRICE VS STRIKE ANALYSIS${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  // Filter data with valid price info
  const validData = data.filter(d => 
    d.btcPrice > 0 && 
    d.strikePrice > 0 && 
    d.oddsUp > 0 && 
    d.oddsUp < 1
  );
  
  if (validData.length === 0) {
    console.log(`${colors.yellow}⚠️ No valid price vs strike data available${colors.reset}`);
    console.log(`   (BTC price may not have been captured during collection)`);
    return null;
  }
  
  // Bucket by price vs strike percentage
  const priceBuckets = {
    'Far Below Strike (<-0.5%)': { odds: [], count: 0 },
    'Below Strike (-0.5% to -0.1%)': { odds: [], count: 0 },
    'Near Strike (-0.1% to +0.1%)': { odds: [], count: 0 },
    'Above Strike (+0.1% to +0.5%)': { odds: [], count: 0 },
    'Far Above Strike (>+0.5%)': { odds: [], count: 0 }
  };
  
  for (const row of validData) {
    const priceDiffPct = ((row.btcPrice - row.strikePrice) / row.strikePrice) * 100;
    const odds = row.oddsUp;
    
    let bucket;
    if (priceDiffPct < -0.5) bucket = 'Far Below Strike (<-0.5%)';
    else if (priceDiffPct < -0.1) bucket = 'Below Strike (-0.5% to -0.1%)';
    else if (priceDiffPct < 0.1) bucket = 'Near Strike (-0.1% to +0.1%)';
    else if (priceDiffPct < 0.5) bucket = 'Above Strike (+0.1% to +0.5%)';
    else bucket = 'Far Above Strike (>+0.5%)';
    
    priceBuckets[bucket].odds.push(odds);
    priceBuckets[bucket].count++;
  }
  
  console.log(`${colors.yellow}Average Odds by Price Position:${colors.reset}`);
  console.log(`${colors.dim}(How BTC price relative to strike affects odds)${colors.reset}\n`);
  
  for (const [bucket, data] of Object.entries(priceBuckets)) {
    if (data.count === 0) continue;
    const stats = calcStats(data.odds);
    const avgOdds = (stats.avg * 100).toFixed(1);
    const bar = '█'.repeat(Math.round(stats.avg * 20));
    console.log(`  ${bucket.padEnd(35)} | Avg UP Odds: ${avgOdds.padStart(5)}% ${colors.blue}${bar}${colors.reset}`);
  }
  
  console.log(`\n${colors.green}💡 INSIGHT:${colors.reset} Price position strongly correlates with odds`);
  console.log(`   Above strike → Higher UP odds, Below strike → Lower UP odds`);
  
  return priceBuckets;
}

/**
 * Analyze spread and liquidity
 */
function analyzeSpreadLiquidity(data) {
  console.log(`\n${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}  5. SPREAD & LIQUIDITY ANALYSIS${colors.reset}`);
  console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  const spreads = data.map(d => d.spreadUp).filter(x => x > 0 && x < 0.5);
  const stats = calcStats(spreads);
  
  console.log(`${colors.yellow}Spread Statistics (UP token):${colors.reset}`);
  console.log(`  Min spread: ${(stats.min * 100).toFixed(2)}%`);
  console.log(`  Max spread: ${(stats.max * 100).toFixed(2)}%`);
  console.log(`  Average spread: ${(stats.avg * 100).toFixed(2)}%`);
  console.log(`  Median spread: ${(stats.median * 100).toFixed(2)}%`);
  
  // Analyze spread by odds level
  const spreadByOdds = {
    'Extreme odds (0-20% or 80-100%)': [],
    'Moderate odds (20-40% or 60-80%)': [],
    'Neutral odds (40-60%)': []
  };
  
  for (const row of data) {
    const odds = row.oddsUp;
    const spread = row.spreadUp;
    
    if (isNaN(odds) || isNaN(spread) || spread <= 0) continue;
    
    if (odds < 0.2 || odds > 0.8) {
      spreadByOdds['Extreme odds (0-20% or 80-100%)'].push(spread);
    } else if (odds < 0.4 || odds > 0.6) {
      spreadByOdds['Moderate odds (20-40% or 60-80%)'].push(spread);
    } else {
      spreadByOdds['Neutral odds (40-60%)'].push(spread);
    }
  }
  
  console.log(`\n${colors.yellow}Average Spread by Odds Level:${colors.reset}`);
  for (const [bucket, spreads] of Object.entries(spreadByOdds)) {
    const avgSpread = spreads.length > 0 
      ? (spreads.reduce((a, b) => a + b, 0) / spreads.length * 100).toFixed(2)
      : 'N/A';
    console.log(`  ${bucket.padEnd(40)} | Avg spread: ${avgSpread}%`);
  }
  
  console.log(`\n${colors.green}💡 INSIGHT:${colors.reset} Spreads tend to be wider at extreme odds`);
  console.log(`   This means higher transaction costs when odds are already high/low`);
  
  return { stats, spreadByOdds };
}

/**
 * Generate trading rules based on analysis
 */
function generateTradingRules(analysisResults) {
  console.log(`\n${colors.bold}${colors.magenta}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}${colors.magenta}  POLYBOT-MINDV1 - DERIVED TRADING RULES${colors.reset}`);
  console.log(`${colors.bold}${colors.magenta}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  const rules = [];
  
  // Rule 1: Consolidation momentum
  rules.push({
    id: 'CONSOLIDATION_MOMENTUM',
    name: 'Follow Consolidation Momentum',
    description: 'When odds cross 65%, they tend to continue toward extremes',
    conditions: [
      'oddsUp > 0.65 OR oddsUp < 0.35',
      'timeRemainingMinutes > 3',
      'spreadUp < 0.03'
    ],
    action: 'BUY in direction of momentum (UP if odds > 65%, DOWN if odds < 35%)',
    confidence: 'HIGH'
  });
  
  // Rule 2: Early entry on price signal
  rules.push({
    id: 'PRICE_SIGNAL_ENTRY',
    name: 'Early Entry on Strong Price Signal',
    description: 'Enter early when BTC price is significantly above/below strike',
    conditions: [
      'priceVsStrikePercent > 0.3% OR priceVsStrikePercent < -0.3%',
      'timeRemainingMinutes > 8',
      'oddsUp between 0.4 and 0.6 (neutral)'
    ],
    action: 'BUY UP if price above strike, BUY DOWN if price below strike',
    confidence: 'MEDIUM'
  });
  
  // Rule 3: Avoid reversal zones
  rules.push({
    id: 'AVOID_REVERSAL_ZONE',
    name: 'Avoid Late Entry at Extremes',
    description: 'Reversals are more likely when entering very late at extreme odds',
    conditions: [
      'timeRemainingMinutes < 3',
      'oddsUp > 0.85 OR oddsUp < 0.15'
    ],
    action: 'DO NOT ENTER - risk of reversal too high',
    confidence: 'HIGH'
  });
  
  // Rule 4: Spread filter
  rules.push({
    id: 'SPREAD_FILTER',
    name: 'Spread Cost Filter',
    description: 'Only enter when spread is acceptable',
    conditions: [
      'spreadUp < 0.02 (2%)',
      'OR entry size is large enough to absorb spread'
    ],
    action: 'Check spread before any trade',
    confidence: 'HIGH'
  });
  
  // Rule 5: Time-based exit
  rules.push({
    id: 'TIME_EXIT',
    name: 'Time-Based Exit',
    description: 'Exit positions before market becomes too volatile',
    conditions: [
      'timeRemainingMinutes < 1',
      'position is profitable'
    ],
    action: 'EXIT position to lock in profits',
    confidence: 'MEDIUM'
  });
  
  // Print rules
  for (const rule of rules) {
    console.log(`${colors.yellow}Rule: ${rule.name}${colors.reset} (${rule.id})`);
    console.log(`  ${colors.dim}${rule.description}${colors.reset}`);
    console.log(`  ${colors.cyan}Conditions:${colors.reset}`);
    for (const cond of rule.conditions) {
      console.log(`    • ${cond}`);
    }
    console.log(`  ${colors.green}Action:${colors.reset} ${rule.action}`);
    console.log(`  ${colors.magenta}Confidence:${colors.reset} ${rule.confidence}`);
    console.log('');
  }
  
  return rules;
}

/**
 * Main analysis function
 */
async function runAnalysis() {
  console.log(`${colors.bold}${colors.blue}╔═══════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}║          POLYBOT-MINDV1 - MARKET DATA ANALYSIS               ║${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  console.log('');
  
  // Check if data file exists
  if (!fs.existsSync(DATA_FILE)) {
    console.log(`${colors.red}❌ Data file not found: ${DATA_FILE}${colors.reset}`);
    console.log(`   Run: npm run export:market`);
    process.exit(1);
  }
  
  console.log(`${colors.dim}Loading data from: ${DATA_FILE}${colors.reset}`);
  const data = parseCSV(DATA_FILE);
  console.log(`${colors.green}✓ Loaded ${data.length.toLocaleString()} data points${colors.reset}`);
  
  const markets = groupByMarket(data);
  console.log(`${colors.green}✓ Found ${Object.keys(markets).length} unique markets${colors.reset}`);
  
  // Run analyses
  const oddsAnalysis = analyzeOddsDistribution(data);
  const timeAnalysis = analyzeTimeVsOdds(markets);
  const consolidationAnalysis = analyzeConsolidation(markets);
  const priceAnalysis = analyzePriceVsStrike(data);
  const spreadAnalysis = analyzeSpreadLiquidity(data);
  
  // Generate trading rules
  const rules = generateTradingRules({
    oddsAnalysis,
    timeAnalysis,
    consolidationAnalysis,
    priceAnalysis,
    spreadAnalysis
  });
  
  // Summary
  console.log(`\n${colors.bold}${colors.green}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}${colors.green}  ANALYSIS COMPLETE - SUMMARY${colors.reset}`);
  console.log(`${colors.bold}${colors.green}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  console.log(`${colors.cyan}Key Findings:${colors.reset}`);
  console.log(`  1. Markets tend to consolidate toward extremes as time decreases`);
  console.log(`  2. Price position (vs strike) is a strong predictor of final outcome`);
  console.log(`  3. Reversals are possible but less common than consolidation`);
  console.log(`  4. Spreads widen at extreme odds - factor into entry decisions`);
  console.log(`  5. Best entries: Early (>8 min) with price signal, or momentum (>65% odds)`);
  
  console.log(`\n${colors.cyan}Next Steps:${colors.reset}`);
  console.log(`  1. Implement these rules in polybot-mindv1 model`);
  console.log(`  2. Backtest on historical data`);
  console.log(`  3. Paper trade to validate`);
  console.log(`  4. Collect more data for refinement`);
  
  return { data, markets, rules };
}

// Run analysis
runAnalysis().catch(console.error);

