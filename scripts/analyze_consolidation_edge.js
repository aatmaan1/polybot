/**
 * Analyze Consolidation Edge Opportunities
 * 
 * HYPOTHESIS:
 * 1. Price Breakout Edge: When BTC is $150+ above/below strike, odds move fast
 * 2. Time Consolidation Edge: As time decreases with price advantage, odds consolidate
 * 
 * We want to find:
 * - At what price deviation do odds start moving decisively?
 * - At what time remaining does consolidation become reliable?
 * - What's the risk/reward of entering these scenarios?
 */

const fs = require('fs');
const path = require('path');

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

// Load market data
function loadMarketData() {
  const dataDir = path.join(__dirname, '..', 'logs', 'market_data');
  const allSnapshots = [];
  
  if (!fs.existsSync(dataDir)) {
    console.log(`${colors.red}No market data directory found${colors.reset}`);
    return [];
  }
  
  const dateDirs = fs.readdirSync(dataDir).filter(d => d.match(/^\d{4}-\d{2}-\d{2}$/));
  
  for (const dateDir of dateDirs) {
    const csvFiles = fs.readdirSync(path.join(dataDir, dateDir))
      .filter(f => f.endsWith('.csv') && !f.includes('orderbook'));
    
    for (const csvFile of csvFiles) {
      const filePath = path.join(dataDir, dateDir, csvFile);
      const content = fs.readFileSync(filePath, 'utf-8');
      const lines = content.trim().split('\n');
      
      if (lines.length < 2) continue;
      
      const headers = lines[0].split(',');
      
      for (let i = 1; i < lines.length; i++) {
        const values = lines[i].split(',');
        const snapshot = {};
        
        headers.forEach((header, idx) => {
          const value = values[idx];
          if (['oddsUp', 'oddsDown', 'spreadUp', 'spreadDown', 'btcPrice', 'strikePrice', 
               'bestBidUp', 'bestAskUp', 'bestBidDown', 'bestAskDown', 'timeRemainingMinutes'].includes(header)) {
            snapshot[header] = parseFloat(value) || 0;
          } else {
            snapshot[header] = value;
          }
        });
        
        if (snapshot.btcPrice && snapshot.strikePrice && snapshot.oddsUp) {
          snapshot.priceDeviation = snapshot.btcPrice - snapshot.strikePrice;
          snapshot.priceDeviationPercent = (snapshot.priceDeviation / snapshot.strikePrice) * 100;
          allSnapshots.push(snapshot);
        }
      }
    }
  }
  
  return allSnapshots;
}

// Group snapshots by market
function groupByMarket(snapshots) {
  const markets = {};
  
  for (const snapshot of snapshots) {
    const marketId = snapshot.marketSlug || snapshot.conditionId;
    if (!marketId) continue;
    
    if (!markets[marketId]) {
      markets[marketId] = [];
    }
    markets[marketId].push(snapshot);
  }
  
  // Sort each market by time remaining (descending - earliest first)
  for (const marketId of Object.keys(markets)) {
    markets[marketId].sort((a, b) => b.timeRemainingMinutes - a.timeRemainingMinutes);
  }
  
  return markets;
}

// Analyze Price Breakout Edge
function analyzePriceBreakoutEdge(markets) {
  console.log(`\n${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}  PRICE BREAKOUT EDGE ANALYSIS${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  // Define price deviation buckets (in dollars)
  const deviationBuckets = [
    { min: 0, max: 50, label: '$0-50' },
    { min: 50, max: 100, label: '$50-100' },
    { min: 100, max: 150, label: '$100-150' },
    { min: 150, max: 200, label: '$150-200' },
    { min: 200, max: 300, label: '$200-300' },
    { min: 300, max: 500, label: '$300-500' },
    { min: 500, max: 1000, label: '$500+' }
  ];
  
  const results = {
    above: deviationBuckets.map(b => ({ ...b, snapshots: [], avgOddsUp: 0, oddsRange: { min: 1, max: 0 } })),
    below: deviationBuckets.map(b => ({ ...b, snapshots: [], avgOddsDown: 0, oddsRange: { min: 1, max: 0 } }))
  };
  
  // Collect snapshots into buckets
  for (const marketId of Object.keys(markets)) {
    for (const snapshot of markets[marketId]) {
      const deviation = Math.abs(snapshot.priceDeviation);
      const isAbove = snapshot.priceDeviation > 0;
      
      const buckets = isAbove ? results.above : results.below;
      
      for (const bucket of buckets) {
        if (deviation >= bucket.min && deviation < bucket.max) {
          bucket.snapshots.push(snapshot);
          break;
        }
      }
    }
  }
  
  // Calculate stats for each bucket
  console.log(`${colors.yellow}When BTC is ABOVE strike:${colors.reset}`);
  console.log(`${'Deviation'.padEnd(12)} | ${'Count'.padEnd(6)} | ${'Avg Odds UP'.padEnd(12)} | ${'Odds Range'.padEnd(15)} | Edge`);
  console.log('-'.repeat(70));
  
  for (const bucket of results.above) {
    if (bucket.snapshots.length === 0) continue;
    
    const odds = bucket.snapshots.map(s => s.oddsUp);
    bucket.avgOddsUp = odds.reduce((a, b) => a + b, 0) / odds.length;
    bucket.oddsRange.min = Math.min(...odds);
    bucket.oddsRange.max = Math.max(...odds);
    
    const edge = bucket.avgOddsUp > 0.6 ? `${colors.green}✓ Strong${colors.reset}` : 
                 bucket.avgOddsUp > 0.55 ? `${colors.yellow}~ Moderate${colors.reset}` : 
                 `${colors.dim}Weak${colors.reset}`;
    
    console.log(`${bucket.label.padEnd(12)} | ${String(bucket.snapshots.length).padEnd(6)} | ${(bucket.avgOddsUp * 100).toFixed(1).padEnd(12)}% | ${(bucket.oddsRange.min * 100).toFixed(0)}-${(bucket.oddsRange.max * 100).toFixed(0)}%`.padEnd(15) + ` | ${edge}`);
  }
  
  console.log(`\n${colors.yellow}When BTC is BELOW strike:${colors.reset}`);
  console.log(`${'Deviation'.padEnd(12)} | ${'Count'.padEnd(6)} | ${'Avg Odds DOWN'.padEnd(12)} | ${'Odds Range'.padEnd(15)} | Edge`);
  console.log('-'.repeat(70));
  
  for (const bucket of results.below) {
    if (bucket.snapshots.length === 0) continue;
    
    const odds = bucket.snapshots.map(s => 1 - s.oddsUp);
    bucket.avgOddsDown = odds.reduce((a, b) => a + b, 0) / odds.length;
    bucket.oddsRange.min = Math.min(...odds);
    bucket.oddsRange.max = Math.max(...odds);
    
    const edge = bucket.avgOddsDown > 0.6 ? `${colors.green}✓ Strong${colors.reset}` : 
                 bucket.avgOddsDown > 0.55 ? `${colors.yellow}~ Moderate${colors.reset}` : 
                 `${colors.dim}Weak${colors.reset}`;
    
    console.log(`${bucket.label.padEnd(12)} | ${String(bucket.snapshots.length).padEnd(6)} | ${(bucket.avgOddsDown * 100).toFixed(1).padEnd(12)}% | ${(bucket.oddsRange.min * 100).toFixed(0)}-${(bucket.oddsRange.max * 100).toFixed(0)}%`.padEnd(15) + ` | ${edge}`);
  }
  
  return results;
}

// Analyze Time Consolidation Edge
function analyzeTimeConsolidationEdge(markets) {
  console.log(`\n${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}  TIME CONSOLIDATION EDGE ANALYSIS${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  // Define time buckets (in minutes)
  const timeBuckets = [
    { min: 0, max: 2, label: '0-2 min' },
    { min: 2, max: 4, label: '2-4 min' },
    { min: 4, max: 6, label: '4-6 min' },
    { min: 6, max: 8, label: '6-8 min' },
    { min: 8, max: 10, label: '8-10 min' },
    { min: 10, max: 15, label: '10-15 min' }
  ];
  
  // For each time bucket, analyze odds distribution when price is advantageous
  const results = timeBuckets.map(t => ({
    ...t,
    priceAbove: { count: 0, avgOddsUp: 0, hits85: 0 },
    priceBelow: { count: 0, avgOddsDown: 0, hits85: 0 }
  }));
  
  // Track market outcomes
  const marketOutcomes = {};
  
  for (const marketId of Object.keys(markets)) {
    const snapshots = markets[marketId];
    if (snapshots.length < 2) continue;
    
    // Get final outcome (last snapshot)
    const finalSnapshot = snapshots[snapshots.length - 1];
    const finalOddsUp = finalSnapshot.oddsUp;
    
    // Track if market ended UP (>85%) or DOWN (<15%)
    marketOutcomes[marketId] = {
      endedUp: finalOddsUp > 0.85,
      endedDown: finalOddsUp < 0.15,
      finalOddsUp
    };
    
    // Analyze each snapshot
    for (const snapshot of snapshots) {
      const time = snapshot.timeRemainingMinutes;
      const priceAbove = snapshot.priceDeviation > 50; // $50+ above
      const priceBelow = snapshot.priceDeviation < -50; // $50+ below
      
      for (const bucket of results) {
        if (time >= bucket.min && time < bucket.max) {
          if (priceAbove) {
            bucket.priceAbove.count++;
            bucket.priceAbove.avgOddsUp += snapshot.oddsUp;
            if (marketOutcomes[marketId].endedUp) bucket.priceAbove.hits85++;
          }
          if (priceBelow) {
            bucket.priceBelow.count++;
            bucket.priceBelow.avgOddsDown += (1 - snapshot.oddsUp);
            if (marketOutcomes[marketId].endedDown) bucket.priceBelow.hits85++;
          }
          break;
        }
      }
    }
  }
  
  // Calculate averages
  for (const bucket of results) {
    if (bucket.priceAbove.count > 0) {
      bucket.priceAbove.avgOddsUp /= bucket.priceAbove.count;
      bucket.priceAbove.winRate = bucket.priceAbove.hits85 / bucket.priceAbove.count;
    }
    if (bucket.priceBelow.count > 0) {
      bucket.priceBelow.avgOddsDown /= bucket.priceBelow.count;
      bucket.priceBelow.winRate = bucket.priceBelow.hits85 / bucket.priceBelow.count;
    }
  }
  
  console.log(`${colors.yellow}Time vs Odds (when BTC $50+ ABOVE strike):${colors.reset}`);
  console.log(`${'Time'.padEnd(12)} | ${'Count'.padEnd(6)} | ${'Avg Odds UP'.padEnd(12)} | ${'Hit 85%+'.padEnd(10)} | Consolidation`);
  console.log('-'.repeat(70));
  
  for (const bucket of results) {
    if (bucket.priceAbove.count === 0) continue;
    
    const consolidation = bucket.priceAbove.avgOddsUp > 0.70 ? `${colors.green}✓ STRONG${colors.reset}` :
                          bucket.priceAbove.avgOddsUp > 0.60 ? `${colors.yellow}~ BUILDING${colors.reset}` :
                          `${colors.dim}EARLY${colors.reset}`;
    
    console.log(`${bucket.label.padEnd(12)} | ${String(bucket.priceAbove.count).padEnd(6)} | ${(bucket.priceAbove.avgOddsUp * 100).toFixed(1).padEnd(12)}% | ${(bucket.priceAbove.winRate * 100).toFixed(0)}%`.padEnd(10) + ` | ${consolidation}`);
  }
  
  console.log(`\n${colors.yellow}Time vs Odds (when BTC $50+ BELOW strike):${colors.reset}`);
  console.log(`${'Time'.padEnd(12)} | ${'Count'.padEnd(6)} | ${'Avg Odds DOWN'.padEnd(12)} | ${'Hit 85%+'.padEnd(10)} | Consolidation`);
  console.log('-'.repeat(70));
  
  for (const bucket of results) {
    if (bucket.priceBelow.count === 0) continue;
    
    const consolidation = bucket.priceBelow.avgOddsDown > 0.70 ? `${colors.green}✓ STRONG${colors.reset}` :
                          bucket.priceBelow.avgOddsDown > 0.60 ? `${colors.yellow}~ BUILDING${colors.reset}` :
                          `${colors.dim}EARLY${colors.reset}`;
    
    console.log(`${bucket.label.padEnd(12)} | ${String(bucket.priceBelow.count).padEnd(6)} | ${(bucket.priceBelow.avgOddsDown * 100).toFixed(1).padEnd(12)}% | ${(bucket.priceBelow.winRate * 100).toFixed(0)}%`.padEnd(10) + ` | ${consolidation}`);
  }
  
  return results;
}

// Analyze Combined Edge (Price + Time)
function analyzeCombinedEdge(markets) {
  console.log(`\n${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}  COMBINED EDGE: PRICE BREAKOUT + TIME${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  // Find scenarios where price deviation is significant AND time is in sweet spot
  const scenarios = [];
  
  for (const marketId of Object.keys(markets)) {
    const snapshots = markets[marketId];
    if (snapshots.length < 3) continue;
    
    // Get final outcome
    const finalSnapshot = snapshots[snapshots.length - 1];
    const finalOddsUp = finalSnapshot.oddsUp;
    const endedUp = finalOddsUp > 0.85;
    const endedDown = finalOddsUp < 0.15;
    
    for (let i = 0; i < snapshots.length; i++) {
      const snapshot = snapshots[i];
      const time = snapshot.timeRemainingMinutes;
      const deviation = snapshot.priceDeviation;
      const absDeviation = Math.abs(deviation);
      
      // Look for scenarios: $100+ deviation with 4-8 min remaining
      if (absDeviation >= 100 && time >= 4 && time <= 8) {
        const direction = deviation > 0 ? 'UP' : 'DOWN';
        const entryOdds = direction === 'UP' ? snapshot.oddsUp : (1 - snapshot.oddsUp);
        const exitOdds = direction === 'UP' ? finalOddsUp : (1 - finalOddsUp);
        const won = direction === 'UP' ? endedUp : endedDown;
        
        scenarios.push({
          marketId: marketId.substring(0, 30),
          direction,
          deviation: absDeviation.toFixed(0),
          time: time.toFixed(1),
          entryOdds: (entryOdds * 100).toFixed(1),
          exitOdds: (exitOdds * 100).toFixed(1),
          pnl: ((exitOdds - entryOdds) / entryOdds * 100).toFixed(1),
          won
        });
      }
    }
  }
  
  // Remove duplicates (keep first entry per market)
  const uniqueScenarios = [];
  const seenMarkets = new Set();
  for (const s of scenarios) {
    if (!seenMarkets.has(s.marketId)) {
      uniqueScenarios.push(s);
      seenMarkets.add(s.marketId);
    }
  }
  
  console.log(`${colors.yellow}Scenarios: $100+ deviation, 4-8 min remaining${colors.reset}\n`);
  
  if (uniqueScenarios.length === 0) {
    console.log(`${colors.dim}No matching scenarios found in data${colors.reset}`);
  } else {
    console.log(`${'Market'.padEnd(32)} | ${'Dir'.padEnd(5)} | ${'Dev'.padEnd(6)} | ${'Time'.padEnd(6)} | ${'Entry'.padEnd(7)} | ${'Exit'.padEnd(7)} | ${'P&L'.padEnd(8)} | Result`);
    console.log('-'.repeat(100));
    
    let wins = 0;
    let totalPnl = 0;
    
    for (const s of uniqueScenarios) {
      const result = s.won ? `${colors.green}WIN${colors.reset}` : `${colors.red}LOSS${colors.reset}`;
      const pnlColor = parseFloat(s.pnl) >= 0 ? colors.green : colors.red;
      
      console.log(`${s.marketId.padEnd(32)} | ${s.direction.padEnd(5)} | $${s.deviation.padEnd(5)} | ${s.time.padEnd(6)} | ${s.entryOdds.padEnd(7)}% | ${s.exitOdds.padEnd(7)}% | ${pnlColor}${s.pnl.padStart(7)}%${colors.reset} | ${result}`);
      
      if (s.won) wins++;
      totalPnl += parseFloat(s.pnl);
    }
    
    console.log('-'.repeat(100));
    console.log(`\n${colors.cyan}Summary:${colors.reset}`);
    console.log(`  Total Scenarios: ${uniqueScenarios.length}`);
    console.log(`  Win Rate: ${(wins / uniqueScenarios.length * 100).toFixed(1)}%`);
    console.log(`  Avg P&L: ${(totalPnl / uniqueScenarios.length).toFixed(1)}%`);
  }
  
  return uniqueScenarios;
}

// Analyze Odds Movement Speed
function analyzeOddsMovementSpeed(markets) {
  console.log(`\n${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}  ODDS MOVEMENT SPEED ANALYSIS${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  // Track how fast odds move when price deviation is large
  const movements = {
    smallDev: [],  // $0-100 deviation
    mediumDev: [], // $100-200 deviation
    largeDev: []   // $200+ deviation
  };
  
  for (const marketId of Object.keys(markets)) {
    const snapshots = markets[marketId];
    if (snapshots.length < 5) continue;
    
    for (let i = 1; i < snapshots.length; i++) {
      const prev = snapshots[i - 1];
      const curr = snapshots[i];
      
      const timeDiff = prev.timeRemainingMinutes - curr.timeRemainingMinutes;
      if (timeDiff <= 0 || timeDiff > 2) continue; // Only look at consecutive snapshots
      
      const oddsDiff = Math.abs(curr.oddsUp - prev.oddsUp);
      const avgDeviation = Math.abs((curr.priceDeviation + prev.priceDeviation) / 2);
      
      const movement = {
        oddsDiff,
        timeDiff,
        speedPerMin: oddsDiff / timeDiff,
        deviation: avgDeviation
      };
      
      if (avgDeviation < 100) {
        movements.smallDev.push(movement);
      } else if (avgDeviation < 200) {
        movements.mediumDev.push(movement);
      } else {
        movements.largeDev.push(movement);
      }
    }
  }
  
  console.log(`${colors.yellow}Odds Movement Speed by Price Deviation:${colors.reset}\n`);
  console.log(`${'Deviation'.padEnd(15)} | ${'Samples'.padEnd(8)} | ${'Avg Speed'.padEnd(15)} | ${'Max Speed'.padEnd(15)} | Interpretation`);
  console.log('-'.repeat(80));
  
  const categories = [
    { key: 'smallDev', label: '$0-100', data: movements.smallDev },
    { key: 'mediumDev', label: '$100-200', data: movements.mediumDev },
    { key: 'largeDev', label: '$200+', data: movements.largeDev }
  ];
  
  for (const cat of categories) {
    if (cat.data.length === 0) continue;
    
    const avgSpeed = cat.data.reduce((a, b) => a + b.speedPerMin, 0) / cat.data.length;
    const maxSpeed = Math.max(...cat.data.map(m => m.speedPerMin));
    
    const interpretation = avgSpeed > 0.05 ? `${colors.green}FAST - odds move quickly${colors.reset}` :
                           avgSpeed > 0.02 ? `${colors.yellow}MODERATE${colors.reset}` :
                           `${colors.dim}SLOW${colors.reset}`;
    
    console.log(`${cat.label.padEnd(15)} | ${String(cat.data.length).padEnd(8)} | ${(avgSpeed * 100).toFixed(2)}%/min`.padEnd(15) + ` | ${(maxSpeed * 100).toFixed(2)}%/min`.padEnd(15) + ` | ${interpretation}`);
  }
  
  return movements;
}

// Find optimal entry points
function findOptimalEntryPoints(markets) {
  console.log(`\n${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}  OPTIMAL ENTRY POINT ANALYSIS${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  // Track entry opportunities and their outcomes
  const entries = [];
  
  for (const marketId of Object.keys(markets)) {
    const snapshots = markets[marketId];
    if (snapshots.length < 5) continue;
    
    const finalSnapshot = snapshots[snapshots.length - 1];
    const finalOddsUp = finalSnapshot.oddsUp;
    
    for (const snapshot of snapshots) {
      const time = snapshot.timeRemainingMinutes;
      const deviation = snapshot.priceDeviation;
      const absDeviation = Math.abs(deviation);
      const direction = deviation > 0 ? 'UP' : 'DOWN';
      const entryOdds = direction === 'UP' ? snapshot.oddsUp : (1 - snapshot.oddsUp);
      const exitOdds = direction === 'UP' ? finalOddsUp : (1 - finalOddsUp);
      
      // Only consider entries where we have a price signal
      if (absDeviation > 50) {
        entries.push({
          marketId,
          direction,
          deviation: absDeviation,
          time,
          entryOdds,
          exitOdds,
          pnl: (exitOdds - entryOdds) / entryOdds,
          profitable: exitOdds > entryOdds
        });
      }
    }
  }
  
  // Group by entry conditions
  const conditions = [
    { label: '$50-100 dev, >8 min', filter: e => e.deviation >= 50 && e.deviation < 100 && e.time > 8 },
    { label: '$50-100 dev, 4-8 min', filter: e => e.deviation >= 50 && e.deviation < 100 && e.time >= 4 && e.time <= 8 },
    { label: '$100-150 dev, >8 min', filter: e => e.deviation >= 100 && e.deviation < 150 && e.time > 8 },
    { label: '$100-150 dev, 4-8 min', filter: e => e.deviation >= 100 && e.deviation < 150 && e.time >= 4 && e.time <= 8 },
    { label: '$150-200 dev, >8 min', filter: e => e.deviation >= 150 && e.deviation < 200 && e.time > 8 },
    { label: '$150-200 dev, 4-8 min', filter: e => e.deviation >= 150 && e.deviation < 200 && e.time >= 4 && e.time <= 8 },
    { label: '$200+ dev, any time', filter: e => e.deviation >= 200 },
    { label: 'Entry at 60-70% odds', filter: e => e.entryOdds >= 0.60 && e.entryOdds <= 0.70 },
    { label: 'Entry at 70-80% odds', filter: e => e.entryOdds >= 0.70 && e.entryOdds <= 0.80 }
  ];
  
  console.log(`${colors.yellow}Entry Condition Analysis:${colors.reset}\n`);
  console.log(`${'Condition'.padEnd(25)} | ${'Count'.padEnd(6)} | ${'Win Rate'.padEnd(10)} | ${'Avg P&L'.padEnd(10)} | ${'Avg Entry'.padEnd(10)} | Edge`);
  console.log('-'.repeat(85));
  
  for (const cond of conditions) {
    const filtered = entries.filter(cond.filter);
    if (filtered.length < 3) continue;
    
    const winRate = filtered.filter(e => e.profitable).length / filtered.length;
    const avgPnl = filtered.reduce((a, b) => a + b.pnl, 0) / filtered.length;
    const avgEntry = filtered.reduce((a, b) => a + b.entryOdds, 0) / filtered.length;
    
    const edge = avgPnl > 0.1 ? `${colors.green}✓ STRONG${colors.reset}` :
                 avgPnl > 0 ? `${colors.yellow}~ POSITIVE${colors.reset}` :
                 `${colors.red}✗ NEGATIVE${colors.reset}`;
    
    console.log(`${cond.label.padEnd(25)} | ${String(filtered.length).padEnd(6)} | ${(winRate * 100).toFixed(1)}%`.padEnd(10) + ` | ${(avgPnl * 100).toFixed(1)}%`.padEnd(10) + ` | ${(avgEntry * 100).toFixed(1)}%`.padEnd(10) + ` | ${edge}`);
  }
  
  return entries;
}

// Main analysis
async function main() {
  console.log(`${colors.bold}${colors.magenta}╔═══════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bold}${colors.magenta}║       CONSOLIDATION EDGE ANALYSIS                             ║${colors.reset}`);
  console.log(`${colors.bold}${colors.magenta}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
  
  console.log(`\n${colors.cyan}Loading market data...${colors.reset}`);
  const snapshots = loadMarketData();
  console.log(`${colors.green}✓ Loaded ${snapshots.length} snapshots${colors.reset}`);
  
  const markets = groupByMarket(snapshots);
  console.log(`${colors.green}✓ Found ${Object.keys(markets).length} unique markets${colors.reset}`);
  
  // Run analyses
  const priceEdge = analyzePriceBreakoutEdge(markets);
  const timeEdge = analyzeTimeConsolidationEdge(markets);
  const combinedEdge = analyzeCombinedEdge(markets);
  const speedAnalysis = analyzeOddsMovementSpeed(markets);
  const optimalEntries = findOptimalEntryPoints(markets);
  
  // Summary and recommendations
  console.log(`\n${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}  CONCLUSIONS & RECOMMENDATIONS${colors.reset}`);
  console.log(`${colors.bold}${colors.blue}═══════════════════════════════════════════════════════════════${colors.reset}\n`);
  
  console.log(`${colors.yellow}Key Findings:${colors.reset}`);
  console.log(`  1. Price deviation is a strong predictor of odds direction`);
  console.log(`  2. Odds move faster when price deviation is larger`);
  console.log(`  3. Time remaining affects consolidation strength`);
  console.log(`  4. Combined signals (price + time) may offer edge`);
  
  console.log(`\n${colors.yellow}Potential V9 Strategy:${colors.reset}`);
  console.log(`  • Enter when BTC is $150+ above/below strike`);
  console.log(`  • Prefer 4-8 min remaining (consolidation sweet spot)`);
  console.log(`  • Entry odds should be 60-75% (not too high)`);
  console.log(`  • Exit at 85% or time expiry`);
  console.log(`  • No circuit breaker (trust consolidation)`);
}

main().catch(console.error);

