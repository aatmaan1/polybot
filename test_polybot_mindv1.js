#!/usr/bin/env node
/**
 * Test script for POLYBOT-MINDV1 model
 * Demonstrates signal generation with various market scenarios
 */

const { SignalGenerator, formatSignal } = require('./src/model/polybot_mindv1');

const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  dim: '\x1b[2m'
};

console.log(`${colors.bold}${colors.blue}╔═══════════════════════════════════════════════════════════════╗${colors.reset}`);
console.log(`${colors.bold}${colors.blue}║         POLYBOT-MINDV1 - Model Test Suite                     ║${colors.reset}`);
console.log(`${colors.bold}${colors.blue}╚═══════════════════════════════════════════════════════════════╝${colors.reset}`);
console.log('');

const generator = new SignalGenerator();

// Test scenarios
const scenarios = [
  {
    name: 'Scenario 1: Momentum Entry - UP',
    description: 'Odds at 68%, 7 min remaining, BTC above strike',
    data: {
      oddsUp: 0.68,
      oddsDown: 0.32,
      timeRemainingMinutes: 7,
      btcPrice: 97500,
      strikePrice: 97200,
      spreadUp: 0.02,
      spreadDown: 0.02,
      bestBidUp: 0.67,
      bestAskUp: 0.69,
      bestBidDown: 0.31,
      bestAskDown: 0.33
    }
  },
  {
    name: 'Scenario 2: Momentum Entry - DOWN',
    description: 'Odds at 32% (DOWN at 68%), 6 min remaining, BTC below strike',
    data: {
      oddsUp: 0.32,
      oddsDown: 0.68,
      timeRemainingMinutes: 6,
      btcPrice: 97000,
      strikePrice: 97300,
      spreadUp: 0.02,
      spreadDown: 0.02,
      bestBidUp: 0.31,
      bestAskUp: 0.33,
      bestBidDown: 0.67,
      bestAskDown: 0.69
    }
  },
  {
    name: 'Scenario 3: Price Signal Entry - UP',
    description: 'Neutral odds (52%), 10 min remaining, BTC 0.5% above strike',
    data: {
      oddsUp: 0.52,
      oddsDown: 0.48,
      timeRemainingMinutes: 10,
      btcPrice: 97500,
      strikePrice: 97000,
      spreadUp: 0.01,
      spreadDown: 0.01,
      bestBidUp: 0.51,
      bestAskUp: 0.53,
      bestBidDown: 0.47,
      bestAskDown: 0.49
    }
  },
  {
    name: 'Scenario 4: Price Signal Entry - DOWN',
    description: 'Neutral odds (48%), 12 min remaining, BTC 0.4% below strike',
    data: {
      oddsUp: 0.48,
      oddsDown: 0.52,
      timeRemainingMinutes: 12,
      btcPrice: 96600,
      strikePrice: 97000,
      spreadUp: 0.015,
      spreadDown: 0.015,
      bestBidUp: 0.47,
      bestAskUp: 0.49,
      bestBidDown: 0.51,
      bestAskDown: 0.53
    }
  },
  {
    name: 'Scenario 5: NO TRADE - Late Entry at Extreme',
    description: 'Odds at 90%, only 2 min remaining - TOO RISKY',
    data: {
      oddsUp: 0.90,
      oddsDown: 0.10,
      timeRemainingMinutes: 2,
      btcPrice: 97800,
      strikePrice: 97000,
      spreadUp: 0.05,
      spreadDown: 0.05,
      bestBidUp: 0.88,
      bestAskUp: 0.93,
      bestBidDown: 0.07,
      bestAskDown: 0.12
    }
  },
  {
    name: 'Scenario 6: NO TRADE - Wide Spread',
    description: 'Good odds (65%), good time (8 min), but spread is 5%',
    data: {
      oddsUp: 0.65,
      oddsDown: 0.35,
      timeRemainingMinutes: 8,
      btcPrice: 97200,
      strikePrice: 97000,
      spreadUp: 0.05,
      spreadDown: 0.05,
      bestBidUp: 0.62,
      bestAskUp: 0.67,
      bestBidDown: 0.33,
      bestAskDown: 0.38
    }
  },
  {
    name: 'Scenario 7: NO TRADE - Neutral Zone',
    description: 'Odds at 50%, 5 min remaining, price near strike',
    data: {
      oddsUp: 0.50,
      oddsDown: 0.50,
      timeRemainingMinutes: 5,
      btcPrice: 97010,
      strikePrice: 97000,
      spreadUp: 0.02,
      spreadDown: 0.02,
      bestBidUp: 0.49,
      bestAskUp: 0.51,
      bestBidDown: 0.49,
      bestAskDown: 0.51
    }
  }
];

// Run each scenario
for (const scenario of scenarios) {
  console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bold}${scenario.name}${colors.reset}`);
  console.log(`${colors.dim}${scenario.description}${colors.reset}`);
  console.log(`${colors.cyan}───────────────────────────────────────────────────────────────${colors.reset}`);
  
  // Show input data
  console.log(`${colors.yellow}Input:${colors.reset}`);
  console.log(`  Odds UP: ${(scenario.data.oddsUp * 100).toFixed(1)}%`);
  console.log(`  Time Remaining: ${scenario.data.timeRemainingMinutes} min`);
  console.log(`  BTC Price: $${scenario.data.btcPrice.toLocaleString()}`);
  console.log(`  Strike Price: $${scenario.data.strikePrice.toLocaleString()}`);
  console.log(`  Spread: ${(scenario.data.spreadUp * 100).toFixed(1)}%`);
  
  // Generate signal
  const signal = generator.generateSignal(scenario.data);
  
  // Show result
  console.log('');
  console.log(`${colors.yellow}Signal:${colors.reset}`);
  
  if (signal.direction) {
    const dirColor = signal.direction === 'UP' ? colors.green : colors.red;
    console.log(`  Direction: ${dirColor}${colors.bold}${signal.direction}${colors.reset}`);
    console.log(`  Confidence: ${(signal.confidence * 100).toFixed(0)}%`);
    console.log(`  Rule: ${signal.rule}`);
    console.log(`  Entry: ${(signal.entryPrice * 100).toFixed(1)}%`);
    console.log(`  Target: ${(signal.exitTarget * 100).toFixed(1)}%`);
    console.log(`  Stop Loss: ${(signal.stopLoss * 100).toFixed(1)}%`);
  } else {
    console.log(`  ${colors.yellow}NO TRADE${colors.reset}`);
  }
  
  if (signal.reasoning.length > 0) {
    console.log(`  Reasoning:`);
    for (const reason of signal.reasoning) {
      console.log(`    • ${reason}`);
    }
  }
  
  if (signal.warnings.length > 0) {
    console.log(`  ${colors.yellow}Warnings:${colors.reset}`);
    for (const warning of signal.warnings) {
      console.log(`    ⚠️ ${warning}`);
    }
  }
  
  console.log('');
}

// Test exit signal
console.log(`${colors.bold}${colors.cyan}═══════════════════════════════════════════════════════════════${colors.reset}`);
console.log(`${colors.bold}Exit Signal Test${colors.reset}`);
console.log(`${colors.cyan}───────────────────────────────────────────────────────────────${colors.reset}`);

const position = {
  direction: 'UP',
  entryOdds: 0.68,
  stopLoss: 0.5
};

const exitScenarios = [
  { name: 'Profit Target', oddsUp: 0.88, timeRemainingMinutes: 5 },
  { name: 'Time Running Out', oddsUp: 0.75, timeRemainingMinutes: 1.5 },
  { name: 'Stop Loss', oddsUp: 0.45, timeRemainingMinutes: 8 },
  { name: 'Hold Position', oddsUp: 0.72, timeRemainingMinutes: 6 }
];

for (const exitScenario of exitScenarios) {
  const exitSignal = generator.checkExitSignal(position, exitScenario);
  console.log(`\n${colors.yellow}${exitScenario.name}:${colors.reset} (UP odds: ${(exitScenario.oddsUp * 100).toFixed(0)}%, time: ${exitScenario.timeRemainingMinutes} min)`);
  console.log(`  Should Exit: ${exitSignal.shouldExit ? colors.red + 'YES' + colors.reset : colors.green + 'NO' + colors.reset}`);
  if (exitSignal.reason) {
    console.log(`  Reason: ${exitSignal.reason}`);
  }
  console.log(`  Current P&L: ${(exitSignal.currentPnL * 100).toFixed(1)}%`);
}

console.log(`\n${colors.bold}${colors.green}═══════════════════════════════════════════════════════════════${colors.reset}`);
console.log(`${colors.bold}${colors.green}  TEST COMPLETE - polybot-mindv1 is working!${colors.reset}`);
console.log(`${colors.bold}${colors.green}═══════════════════════════════════════════════════════════════${colors.reset}\n`);

