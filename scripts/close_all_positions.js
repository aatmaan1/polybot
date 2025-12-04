#!/usr/bin/env node
/**
 * Close all open positions by checking wallet token balances
 */

const { ethers } = require('ethers');
const { getSecret } = require('../src/utils/config');
const { findMarketsByTimeframe, getMarketData } = require('../src/polymarket/market_monitor');
const clob = require('../src/polymarket/clob');
const tradingBot = require('../src/bot/trading_bot');
const positionTracker = require('../src/bot/position_tracker');
require('dotenv').config();
require('dotenv').config({ path: './config/secrets.env' });

const ERC1155_CONTRACT = '0x2953399124F0cBB46d2CbACD8A89cF0599974963'; // Polymarket ERC1155 contract

async function closeAllPositions() {
  console.log('\n═══════════════════════════════════════════════════════════════════════');
  console.log('  CLOSE ALL OPEN POSITIONS');
  console.log('═══════════════════════════════════════════════════════════════════════\n');

  try {
    // Initialize
    await clob.initialize();
    await tradingBot.initialize();

    // Get wallet
    const privateKey = getSecret('privateKey');
    const provider = new ethers.JsonRpcProvider('https://polygon-rpc.com/');
    const wallet = new ethers.Wallet(privateKey, provider);

    console.log(`Wallet: ${wallet.address}\n`);

    // ERC1155 contract interface
    const erc1155Contract = new ethers.Contract(
      ERC1155_CONTRACT,
      [
        'function balanceOf(address account, uint256 id) view returns (uint256)',
        'function balanceOfBatch(address[] accounts, uint256[] ids) view returns (uint256[])'
      ],
      provider
    );

    // Find all markets
    console.log('Finding all BTC-15m markets...');
    const markets = await findMarketsByTimeframe('15m');
    console.log(`Found ${markets.length} markets\n`);

    if (markets.length === 0) {
      console.log('❌ No markets found');
      return;
    }

    let totalPositionsFound = 0;
    let totalPositionsClosed = 0;

    // Check each market
    for (const market of markets) {
      try {
        const fullMarket = await getMarketData(market);
        const marketId = fullMarket.marketId || fullMarket.id;

        if (!fullMarket.upTokenId || !fullMarket.downTokenId) {
          continue;
        }

        // Check token balances
        const [upBalance, downBalance] = await Promise.all([
          erc1155Contract.balanceOf(wallet.address, fullMarket.upTokenId),
          erc1155Contract.balanceOf(wallet.address, fullMarket.downTokenId)
        ]);

        const upBalanceFormatted = parseFloat(ethers.formatUnits(upBalance, 6));
        const downBalanceFormatted = parseFloat(ethers.formatUnits(downBalance, 6));
        const minSize = 5.0;

        if (upBalanceFormatted >= minSize || downBalanceFormatted >= minSize) {
          totalPositionsFound++;
          console.log(`\n📈 Market: ${fullMarket.question || fullMarket.slug}`);
          console.log(`   Market ID: ${marketId}`);
          console.log(`   UP Balance: ${upBalanceFormatted.toFixed(6)} tokens`);
          console.log(`   DOWN Balance: ${downBalanceFormatted.toFixed(6)} tokens`);

          // Get orderbooks for pricing
          const [orderbookUp, orderbookDown] = await Promise.all([
            clob.getOrderbookByTokenId(fullMarket.upTokenId).catch(() => null),
            clob.getOrderbookByTokenId(fullMarket.downTokenId).catch(() => null)
          ]);

          // Close UP position
          if (upBalanceFormatted >= minSize) {
            const bestBid = orderbookUp?.bids?.[0]?.price || 0.5;
            console.log(`\n   💰 Closing UP position:`);
            console.log(`      Size: ${upBalanceFormatted.toFixed(6)} tokens`);
            console.log(`      Best Bid: ${bestBid}`);

            try {
              const tempPosition = {
                id: `close-up-${Date.now()}`,
                tokenId: fullMarket.upTokenId,
                positionSize: upBalanceFormatted,
                entryPrice: 0.5,
                direction: 'UP',
                timestamp: Date.now()
              };

              positionTracker.addPosition(marketId, 'UP', tempPosition);

              const result = await tradingBot.closePosition(marketId, 'UP', tempPosition.id, fullMarket);

              if (result && result.success) {
                console.log(`      ✅ Closed successfully!`);
                console.log(`      Order ID: ${result.orderId}`);
                console.log(`      P&L: $${result.pnl?.toFixed(2) || 'N/A'}`);
                totalPositionsClosed++;
              } else {
                console.log(`      ❌ Failed to close`);
              }
            } catch (error) {
              console.error(`      ❌ Error: ${error.message}`);
            }
          }

          // Close DOWN position
          if (downBalanceFormatted >= minSize) {
            const bestBid = orderbookDown?.bids?.[0]?.price || 0.5;
            console.log(`\n   💰 Closing DOWN position:`);
            console.log(`      Size: ${downBalanceFormatted.toFixed(6)} tokens`);
            console.log(`      Best Bid: ${bestBid}`);

            try {
              const tempPosition = {
                id: `close-down-${Date.now()}`,
                tokenId: fullMarket.downTokenId,
                positionSize: downBalanceFormatted,
                entryPrice: 0.5,
                direction: 'DOWN',
                timestamp: Date.now()
              };

              positionTracker.addPosition(marketId, 'DOWN', tempPosition);

              const result = await tradingBot.closePosition(marketId, 'DOWN', tempPosition.id, fullMarket);

              if (result && result.success) {
                console.log(`      ✅ Closed successfully!`);
                console.log(`      Order ID: ${result.orderId}`);
                console.log(`      P&L: $${result.pnl?.toFixed(2) || 'N/A'}`);
                totalPositionsClosed++;
              } else {
                console.log(`      ❌ Failed to close`);
              }
            } catch (error) {
              console.error(`      ❌ Error: ${error.message}`);
            }
          }
        }
      } catch (error) {
        console.error(`Error processing market: ${error.message}`);
      }
    }

    console.log('\n═══════════════════════════════════════════════════════════════════════');
    console.log('  SUMMARY');
    console.log('═══════════════════════════════════════════════════════════════════════');
    console.log(`Positions found: ${totalPositionsFound}`);
    console.log(`Positions closed: ${totalPositionsClosed}`);
    console.log('═══════════════════════════════════════════════════════════════════════\n');

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    if (error.stack) {
      console.error(error.stack);
    }
  }
}

closeAllPositions();




