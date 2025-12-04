/**
 * Test Script for Trading Bot (Module 4)
 * Allows manual testing of trade execution
 */

const tradingBot = require('./src/bot/trading_bot');
const { findMarketsByTimeframe, getMarketData } = require('./src/polymarket/market_monitor');
const { getLiveOddsFromTokenIds } = require('./src/polymarket/odds');
const readline = require('readline');

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m'
};

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function question(prompt) {
  return new Promise((resolve) => {
    rl.question(prompt, resolve);
  });
}

async function selectMarket() {
  console.log(`\n${colors.bright}${colors.cyan}Select Market Timeframe:${colors.reset}`);
  console.log('1. 15m');
  console.log('2. 1h');
  console.log('3. 4h');
  console.log('4. Daily');
  console.log('5. Weekly');
  
  const choice = await question('\nEnter choice (1-5): ');
  const timeframes = { '1': '15m', '2': '1h', '3': '4h', '4': 'daily', '5': 'weekly' };
  const timeframe = timeframes[choice] || '15m';
  
  console.log(`\n${colors.yellow}Finding latest ${timeframe} market...${colors.reset}`);
  const markets = await findMarketsByTimeframe(timeframe);
  
  if (!markets || markets.length === 0) {
    console.log(`${colors.red}No markets found${colors.reset}`);
    return null;
  }
  
  const market = markets[0];
  console.log(`${colors.green}✓ Found market: ${market.question || market.slug}${colors.reset}`);
  
  // Get comprehensive market data
  const marketData = await getMarketData(market);
  if (!marketData) {
    console.log(`${colors.red}Failed to get market data${colors.reset}`);
    return null;
  }
  
  // Get fresh odds
  let freshOdds = null;
  if (marketData.upTokenId && marketData.downTokenId) {
    const hasActualTokenIds = marketData.upTokenId.toString().length > 10 && 
                              marketData.downTokenId.toString().length > 10;
    if (hasActualTokenIds) {
      freshOdds = await getLiveOddsFromTokenIds(marketData.upTokenId, marketData.downTokenId);
    }
  }
  
  return {
    ...market,
    ...marketData,
    oddsUp: freshOdds?.odds?.up ?? marketData.odds?.up ?? null,
    oddsDown: freshOdds?.odds?.down ?? marketData.odds?.down ?? null,
    bestBidAskUp: freshOdds?.bestBidAsk?.up ?? marketData.bestBidAsk?.up ?? null,
    bestBidAskDown: freshOdds?.bestBidAsk?.down ?? marketData.bestBidAsk?.down ?? null,
    orderbooks: freshOdds?.orderbooks ?? marketData.orderbooks ?? null
  };
}

async function displayMarketInfo(market) {
  console.clear();
  console.log(`\n${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}  MARKET INFORMATION${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`Question: ${market.question || market.slug}`);
  console.log(`Market ID: ${market.marketId || market.id}`);
  console.log(`Timeframe: ${market.period || 'N/A'}`);
  
  if (market.bestBidAskUp && market.bestBidAskDown) {
    console.log(`\n${colors.bright}Current Prices:${colors.reset}`);
    console.log(`  UP:   Buy ${colors.green}${market.bestBidAskUp.ask?.toFixed(4) || 'N/A'}${colors.reset} / Sell ${colors.red}${market.bestBidAskUp.bid?.toFixed(4) || 'N/A'}${colors.reset}`);
    console.log(`  DOWN: Buy ${colors.green}${market.bestBidAskDown.ask?.toFixed(4) || 'N/A'}${colors.reset} / Sell ${colors.red}${market.bestBidAskDown.bid?.toFixed(4) || 'N/A'}${colors.reset}`);
  }
  
  const positions = tradingBot.getPositions(market.marketId || market.id);
  const upCount = positions.up?.length || 0;
  const downCount = positions.down?.length || 0;
  
  console.log(`\n${colors.bright}Current Positions:${colors.reset}`);
  console.log(`  UP:   ${upCount}/${require('./src/bot/trading_rules').getMaxPositionsPerMarket()}`);
  console.log(`  DOWN: ${downCount}/${require('./src/bot/trading_rules').getMaxPositionsPerMarket()}`);
  
  console.log(`\n${colors.bright}Trading Rules:${colors.reset}`);
  const rules = tradingBot.getStats().tradingRules;
  console.log(`  Bet Size: $${rules.betSize}`);
  console.log(`  Max Positions Per Market: ${rules.maxPositionsPerMarket}`);
  console.log(`  Stop Loss Threshold: ${(rules.stopLossThreshold * 100).toFixed(0)}%`);
  console.log(`  Take Profit Threshold: ${(rules.takeProfitThreshold * 100).toFixed(0)}%`);
  
  console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);
}

async function testTrade() {
  try {
    console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}  TRADING BOT TEST${colors.reset}`);
    console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);
    
    // Initialize bot
    console.log(`${colors.yellow}Initializing trading bot...${colors.reset}`);
    await tradingBot.initialize();
    console.log(`${colors.green}✓ Trading bot initialized${colors.reset}\n`);
    
    // Select market
    const market = await selectMarket();
    if (!market) {
      console.log(`${colors.red}Failed to select market${colors.reset}`);
      rl.close();
      return;
    }
    
    while (true) {
      await displayMarketInfo(market);
      
      console.log(`${colors.bright}Options:${colors.reset}`);
      console.log('1. Buy UP');
      console.log('2. Buy DOWN');
      console.log('3. View Positions');
      console.log('4. Close Position');
      console.log('5. Check Stop Loss/Take Profit');
      console.log('6. Select Different Market');
      console.log('7. Exit');
      
      const choice = await question('\nEnter choice (1-7): ');
      
      if (choice === '1') {
        // Buy UP
        const signal = {
          action: 'BUY_UP',
          reason: 'Manual test trade',
          edge: { edgeUp: 0.1 }
        };
        
        console.log(`\n${colors.yellow}Executing BUY UP trade...${colors.reset}`);
        try {
          const result = await tradingBot.executeTrade(signal, market);
          if (result && result.success) {
            console.log(`${colors.green}✓ Trade executed successfully!${colors.reset}`);
            console.log(`Order ID: ${result.orderId}`);
            console.log(`Position Size: ${result.position.positionSize.toFixed(6)}`);
            console.log(`Entry Price: ${result.position.entryPrice.toFixed(6)}`);
            console.log(`Bet Size: $${result.position.betSizeUSD}`);
          } else {
            console.log(`${colors.red}✗ Trade failed or was blocked${colors.reset}`);
          }
        } catch (error) {
          console.log(`${colors.red}✗ Error: ${error.message}${colors.reset}`);
        }
        await question('\nPress Enter to continue...');
        
      } else if (choice === '2') {
        // Buy DOWN
        const signal = {
          action: 'BUY_DOWN',
          reason: 'Manual test trade',
          edge: { edgeDown: 0.1 }
        };
        
        console.log(`\n${colors.yellow}Executing BUY DOWN trade...${colors.reset}`);
        try {
          const result = await tradingBot.executeTrade(signal, market);
          if (result && result.success) {
            console.log(`${colors.green}✓ Trade executed successfully!${colors.reset}`);
            console.log(`Order ID: ${result.orderId}`);
            console.log(`Position Size: ${result.position.positionSize.toFixed(6)}`);
            console.log(`Entry Price: ${result.position.entryPrice.toFixed(6)}`);
            console.log(`Bet Size: $${result.position.betSizeUSD}`);
          } else {
            console.log(`${colors.red}✗ Trade failed or was blocked${colors.reset}`);
          }
        } catch (error) {
          console.log(`${colors.red}✗ Error: ${error.message}${colors.reset}`);
        }
        await question('\nPress Enter to continue...');
        
      } else if (choice === '3') {
        // View positions
        const positions = tradingBot.getPositions(market.marketId || market.id);
        console.log(`\n${colors.bright}${colors.cyan}OPEN POSITIONS:${colors.reset}`);
        
        if (positions.up && positions.up.length > 0) {
          console.log(`\n${colors.green}UP Positions:${colors.reset}`);
          positions.up.forEach((pos, idx) => {
            console.log(`  ${idx + 1}. ID: ${pos.id}`);
            console.log(`     Entry Price: ${pos.entryPrice.toFixed(6)}`);
            console.log(`     Size: ${pos.positionSize.toFixed(6)}`);
            console.log(`     Bet Size: $${pos.betSizeUSD}`);
            console.log(`     Time: ${new Date(pos.timestamp).toLocaleString()}`);
          });
        }
        
        if (positions.down && positions.down.length > 0) {
          console.log(`\n${colors.red}DOWN Positions:${colors.reset}`);
          positions.down.forEach((pos, idx) => {
            console.log(`  ${idx + 1}. ID: ${pos.id}`);
            console.log(`     Entry Price: ${pos.entryPrice.toFixed(6)}`);
            console.log(`     Size: ${pos.positionSize.toFixed(6)}`);
            console.log(`     Bet Size: $${pos.betSizeUSD}`);
            console.log(`     Time: ${new Date(pos.timestamp).toLocaleString()}`);
          });
        }
        
        if ((!positions.up || positions.up.length === 0) && 
            (!positions.down || positions.down.length === 0)) {
          console.log(`  ${colors.yellow}No open positions${colors.reset}`);
        }
        
        await question('\nPress Enter to continue...');
        
      } else if (choice === '4') {
        // Close position
        const positions = tradingBot.getPositions(market.marketId || market.id);
        const allPositions = [
          ...(positions.up || []).map(p => ({ ...p, direction: 'UP' })),
          ...(positions.down || []).map(p => ({ ...p, direction: 'DOWN' }))
        ];
        
        if (allPositions.length === 0) {
          console.log(`${colors.yellow}No positions to close${colors.reset}`);
          await question('\nPress Enter to continue...');
          continue;
        }
        
        console.log(`\n${colors.bright}Select position to close:${colors.reset}`);
        allPositions.forEach((pos, idx) => {
          console.log(`${idx + 1}. ${pos.direction} - Entry: ${pos.entryPrice.toFixed(6)} - Size: ${pos.positionSize.toFixed(6)}`);
        });
        
        const posChoice = await question('\nEnter position number: ');
        const selectedPos = allPositions[parseInt(posChoice) - 1];
        
        if (selectedPos) {
          console.log(`\n${colors.yellow}Closing position...${colors.reset}`);
          try {
            const result = await tradingBot.closePosition(
              market.marketId || market.id,
              selectedPos.direction,
              selectedPos.id,
              market
            );
            if (result && result.success) {
              console.log(`${colors.green}✓ Position closed successfully!${colors.reset}`);
              console.log(`Order ID: ${result.orderId}`);
              console.log(`PnL: $${result.pnl.toFixed(2)} (${result.pnlPercent.toFixed(2)}%)`);
            } else {
              console.log(`${colors.red}✗ Failed to close position${colors.reset}`);
            }
          } catch (error) {
            console.log(`${colors.red}✗ Error: ${error.message}${colors.reset}`);
          }
        }
        
        await question('\nPress Enter to continue...');
        
      } else if (choice === '5') {
        // Check stop loss/take profit
        console.log(`\n${colors.yellow}Checking stop loss and take profit...${colors.reset}`);
        try {
          const closed = await tradingBot.checkStopLossTakeProfit(market);
          if (closed.length > 0) {
            console.log(`${colors.green}✓ Closed ${closed.length} position(s):${colors.reset}`);
            closed.forEach((c, idx) => {
              console.log(`  ${idx + 1}. ${c.reason}`);
              console.log(`     PnL: $${c.pnl.toFixed(2)} (${c.pnlPercent.toFixed(2)}%)`);
            });
          } else {
            console.log(`${colors.yellow}No positions triggered stop loss or take profit${colors.reset}`);
          }
        } catch (error) {
          console.log(`${colors.red}✗ Error: ${error.message}${colors.reset}`);
        }
        await question('\nPress Enter to continue...');
        
      } else if (choice === '6') {
        // Select different market
        const newMarket = await selectMarket();
        if (newMarket) {
          Object.assign(market, newMarket);
        }
        
      } else if (choice === '7') {
        // Exit
        console.log(`\n${colors.cyan}Exiting...${colors.reset}`);
        break;
      }
    }
    
    rl.close();
    
  } catch (error) {
    console.error(`${colors.red}Error:${colors.reset}`, error.message);
    console.error(error.stack);
    rl.close();
  }
}

// Run test
if (require.main === module) {
  testTrade().catch(error => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { testTrade };








