#!/usr/bin/env node
/**
 * Polymarket Auto-Claim Script
 * Automatically finds and redeems all redeemable tokens from resolved markets
 * Uses correct CTF contract and direct redeemPositions calls
 */

require("dotenv").config();
require("dotenv").config({ path: './config/secrets.env' });

const { ethers } = require("ethers");
const { getSecret } = require('../src/utils/config');
const { getContracts } = require('@polymarket/order-utils');
const { findMarketsByTimeframe, getMarketData } = require('../src/polymarket/market_monitor');

const PRIVATE_KEY = getSecret('privateKey') || process.env.PK;
if (!PRIVATE_KEY) throw new Error("Missing PRIVATE_KEY in secrets.env or PK in .env");

const provider = new ethers.JsonRpcProvider("https://polygon-rpc.com");
const wallet = new ethers.Wallet(PRIVATE_KEY, provider);

// ✅ Correct Polymarket CTF contract on Polygon
const CTF_CONTRACT = "0x4D97DCd97eC945f40cF65F87097ACe5EA0476045";

const CTF_ABI = [
  {
    constant: false,
    inputs: [
      { name: 'collateralToken', type: 'address' },
      { name: 'parentCollectionId', type: 'bytes32' },
      { name: 'conditionId', type: 'bytes32' },
      { name: 'indexSets', type: 'uint256[]' },
      { name: 'amount', type: 'uint256' }
    ],
    name: 'redeemPositions',
    outputs: [],
    type: 'function'
  },
  {
    constant: true,
    inputs: [{ name: 'conditionId', type: 'bytes32' }],
    name: 'payoutDenominator',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function'
  },
  {
    constant: true,
    inputs: [
      { name: 'account', type: 'address' },
      { name: 'id', type: 'uint256' }
    ],
    name: 'balanceOf',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function'
  }
];

async function checkSettlement(conditionId) {
  const ctf = new ethers.Contract(CTF_CONTRACT, CTF_ABI, provider);
  
  try {
    const payoutDenom = await ctf.payoutDenominator(conditionId);
    return { settled: payoutDenom === 1n, payoutDenom };
  } catch (error) {
    return { settled: false, error: error.message };
  }
}

async function main() {
  console.log("\n🟣 Polymarket Auto-Claim Starting...");
  console.log("Wallet:", wallet.address);
  console.log("CTF Contract:", CTF_CONTRACT);
  console.log("");

  // Find all BTC-15m markets
  console.log("Finding BTC-15m markets...");
  const markets = await findMarketsByTimeframe('15m');
  console.log(`Found ${markets.length} markets\n`);

  if (markets.length === 0) {
    console.log("No markets found.");
    return;
  }

  const ctf = new ethers.Contract(CTF_CONTRACT, CTF_ABI, provider);
  const contracts = getContracts(137);
  const collateralToken = contracts.Collateral;
  const parentCollectionId = "0x0000000000000000000000000000000000000000000000000000000000000000";

  const redeemablePositions = [];

  // Check each market for settlement and token balances
  for (const market of markets) {
    const conditionId = market.conditionId || market.id;
    if (!conditionId) continue;

    // Get market data to get actual token IDs
    const marketData = await getMarketData(market);
    if (!marketData) continue;

    const upTokenId = marketData.upTokenId;
    const downTokenId = marketData.downTokenId;

    if (!upTokenId || !downTokenId) {
      console.log(`⚠️  Market ${market.slug || conditionId}: Missing token IDs, skipping`);
      continue;
    }

    // Check settlement
    const settlementStatus = await checkSettlement(conditionId);
    if (!settlementStatus.settled) {
      continue; // Skip unsettled markets
    }

    console.log(`✅ Market ${market.slug || conditionId}: SETTLED`);

    // Check token balances
    try {
      const [upBalance, downBalance] = await Promise.all([
        ctf.balanceOf(wallet.address, upTokenId),
        ctf.balanceOf(wallet.address, downTokenId)
      ]);

      const upBalanceFormatted = parseFloat(ethers.formatUnits(upBalance, 6));
      const downBalanceFormatted = parseFloat(ethers.formatUnits(downBalance, 6));

      if (upBalanceFormatted > 0) {
        redeemablePositions.push({
          conditionId,
          market: market.slug || market.question,
          tokenId: upTokenId,
          indexSet: 1, // UP
          amount: upBalance,
          amountFormatted: upBalanceFormatted
        });
        console.log(`  UP tokens: ${upBalanceFormatted.toFixed(6)}`);
      }

      if (downBalanceFormatted > 0) {
        redeemablePositions.push({
          conditionId,
          market: market.slug || market.question,
          tokenId: downTokenId,
          indexSet: 2, // DOWN
          amount: downBalance,
          amountFormatted: downBalanceFormatted
        });
        console.log(`  DOWN tokens: ${downBalanceFormatted.toFixed(6)}`);
      }
    } catch (error) {
      console.log(`  ⚠️  Error checking balances: ${error.message}`);
    }
  }

  console.log("");

  if (redeemablePositions.length === 0) {
    console.log("No redeemable positions found.");
    console.log("This could mean:");
    console.log("  1. No markets are settled yet");
    console.log("  2. No tokens are held in your wallet");
    console.log("  3. Tokens are held by the exchange contract");
    return;
  }

  console.log(`Found ${redeemablePositions.length} redeemable positions:`);
  redeemablePositions.forEach((r, idx) => {
    console.log(`  ${idx + 1}. ${r.market.substring(0, 50)}...`);
    console.log(`     Condition ID: ${r.conditionId.substring(0, 20)}...`);
    console.log(`     Index Set: ${r.indexSet} (${r.indexSet === 1 ? 'UP' : 'DOWN'})`);
    console.log(`     Amount: ${r.amountFormatted.toFixed(6)} tokens`);
  });
  console.log("");

  // Redeem each position
  const ctfWithSigner = new ethers.Contract(CTF_CONTRACT, CTF_ABI, wallet);
  let redeemedCount = 0;
  let totalReceived = 0;

  for (const position of redeemablePositions) {
    try {
      console.log(`💰 Redeeming ${position.amountFormatted.toFixed(6)} tokens (${position.indexSet === 1 ? 'UP' : 'DOWN'})...`);
      
      const tx = await ctfWithSigner.redeemPositions(
        collateralToken,
        parentCollectionId,
        position.conditionId,
        [position.indexSet],
        position.amount,
        { gasLimit: 500000 }
      );

      console.log(`  Transaction sent: ${tx.hash}`);
      const receipt = await tx.wait();
      console.log(`  ✅ Confirmed at block ${receipt.blockNumber}`);

      // Check for USDC.e transfer
      const usdcAddress = collateralToken.toLowerCase();
      const transferSig = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

      for (const log of receipt.logs) {
        if (log.address.toLowerCase() === usdcAddress && log.topics[0] === transferSig) {
          const to = '0x' + log.topics[2].slice(26);
          const value = BigInt(log.data);
          if (to.toLowerCase() === wallet.address.toLowerCase()) {
            const valueFormatted = parseFloat(ethers.formatUnits(value, 6));
            totalReceived += valueFormatted;
            console.log(`  🎉 Received: $${valueFormatted.toFixed(2)} USDC.e`);
          }
        }
      }

      redeemedCount++;
      console.log("");

    } catch (error) {
      console.error(`  ❌ Failed: ${error.message}`);
      if (error.reason) {
        console.error(`  Reason: ${error.reason}`);
      }
      console.log("");
    }
  }

  console.log("═══════════════════════════════════════════════════════════════════════");
  console.log("  REDEMPTION COMPLETE");
  console.log("═══════════════════════════════════════════════════════════════════════");
  console.log("");
  console.log(`Redeemed: ${redeemedCount}/${redeemablePositions.length} positions`);
  if (totalReceived > 0) {
    console.log(`Total USDC.e Received: $${totalReceived.toFixed(2)}`);
  }
  console.log("");

  // Check final balance
  const usdcContract = new ethers.Contract(
    collateralToken,
    ['function balanceOf(address account) view returns (uint256)'],
    provider
  );
  const finalBalance = await usdcContract.balanceOf(wallet.address);
  console.log("Final USDC.e Balance:", ethers.formatUnits(finalBalance, 6));
  console.log("");
}

main().catch((error) => {
  console.error("\n❌ Error:", error.message);
  if (error.stack) {
    console.error(error.stack);
  }
  process.exit(1);
});
