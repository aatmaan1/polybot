#!/usr/bin/env node
/**
 * Direct redemption script for resolved markets
 * Uses correct CTF contract and direct redeemPositions call
 */

require("dotenv").config();
require("dotenv").config({ path: './config/secrets.env' });

const { ethers } = require("ethers");
const { getSecret } = require('../src/utils/config');
const { getContracts } = require('@polymarket/order-utils');

const PRIVATE_KEY = getSecret('privateKey') || process.env.PK;
if (!PRIVATE_KEY) throw new Error("Missing PRIVATE_KEY in secrets.env or PK in .env");

const provider = new ethers.JsonRpcProvider("https://polygon-rpc.com");
const wallet = new ethers.Wallet(PRIVATE_KEY, provider);

// ✅ Correct Polymarket CTF contract on Polygon
const CTF_CONTRACT = "0x4D97DCd97eC945f40cF65F87097ACe5EA0476045";

// CTF ABI - direct redeemPositions call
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
      { name: 'conditionId', type: 'bytes32' },
      { name: 'indexSet', type: 'uint256' }
    ],
    name: 'payoutNumerators',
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
  console.log("\n🟣 Direct Redemption for Resolved Market");
  console.log("Wallet:", wallet.address);
  console.log("CTF Contract:", CTF_CONTRACT);
  console.log("");

  // Known values from your transaction
  const CONDITION_ID = "0xa31595259a117d1a7075edabb07f3e8becde31b3f9491352d5ec718603555724";
  const AMOUNT = "10.0"; // 10 tokens

  console.log("Market: Bitcoin Up or Down - December 1, 3:30-3:45 AM ET");
  console.log("Status: RESOLVED (Outcome: UP)");
  console.log("");
  console.log("Redemption Parameters:");
  console.log("  Condition ID:", CONDITION_ID);
  console.log("  Amount:", AMOUNT, "tokens");
  console.log("  Expected Payout: $10.00 USDC.e");
  console.log("");

  // Check settlement status
  console.log("🔍 Checking settlement status...");
  const settlementStatus = await checkSettlement(CONDITION_ID);
  
  if (!settlementStatus.settled) {
    console.log("❌ Condition NOT SETTLED (payoutDenominator =", settlementStatus.payoutDenom?.toString() || "0)");
    console.log("   Cannot redeem until condition is settled.");
    console.log("   Run: npm run redeem:monitor");
    return;
  }

  console.log("✅ Condition IS SETTLED (payoutDenominator = 1)");
  console.log("");

  const amount = ethers.parseUnits(AMOUNT, 6);
  
  // Get token ID from conditionId and indexSet
  // For now, use the known token ID - in production, derive from conditionId + indexSet
  const TOKEN_ID = "68810166082569328171985132877755923041162444990858299927636428525405453306305";

  console.log("💰 Redemption Parameters:");
  console.log("  Condition ID:", CONDITION_ID);
  console.log("  Token ID:", TOKEN_ID.substring(0, 20) + "...");
  console.log("  Amount:", AMOUNT, "tokens");
  console.log("");

  // Use Redeemer contract for actual redemption (Polymarket-specific)
  const REDEEMER_CONTRACT = "0x1ddf550bbf9b1043d6b7cf71d0edc971dfdcd5d0";
  const REDEEMER_ABI = [
    "function redeemPositions(bytes32[] conditionIds, uint256[] tokenIds, uint256[] amounts)"
  ];
  
  // Get token ID from conditionId and indexSet
  // For now, use the known token ID - in production, derive from conditionId + indexSet
  const TOKEN_ID = "68810166082569328171985132877755923041162444990858299927636428525405453306305";
  
  const redeemer = new ethers.Contract(REDEEMER_CONTRACT, REDEEMER_ABI, wallet);

  try {
    console.log("💰 Sending redemption transaction via Redeemer contract...");
    console.log("");

    const tx = await redeemer.redeemPositions(
      [CONDITION_ID],
      [TOKEN_ID],
      [amount],
      { gasLimit: 500000 }
    );
    
    console.log("✅ Transaction sent!");
    console.log("Hash:", tx.hash);
    console.log("Waiting for confirmation...");
    console.log("");

    const receipt = await tx.wait();

    console.log("═══════════════════════════════════════════════════════════════════════");
    console.log("  ✅✅✅ REDEMPTION SUCCESSFUL! ✅✅✅");
    console.log("═══════════════════════════════════════════════════════════════════════");
    console.log("");
    console.log("Transaction Details:");
    console.log("  Hash:", receipt.transactionHash || receipt.hash || tx.hash);
    console.log("  Block:", receipt.blockNumber);
    console.log("  Gas Used:", receipt.gasUsed.toString());
    console.log("");
    console.log("View on PolygonScan:");
    const txHash = receipt.transactionHash || receipt.hash || tx.hash;
    console.log("  https://polygonscan.com/tx/" + txHash);
    console.log("");

    // Check for USDC.e transfers
    const { getContracts } = require('@polymarket/order-utils');
    const contracts = getContracts(137);
    const usdcAddress = contracts.Collateral.toLowerCase();
    const transferSig = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

    let totalReceived = 0;
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() === usdcAddress && log.topics[0] === transferSig) {
        const to = '0x' + log.topics[2].slice(26);
        const value = BigInt(log.data);
        const valueFormatted = parseFloat(ethers.formatUnits(value, 6));

        if (to.toLowerCase() === wallet.address.toLowerCase()) {
          totalReceived += valueFormatted;
          console.log("🎉 USDC.e Transfer Found!");
          console.log("  Amount:", valueFormatted.toFixed(6), "USDC.e");
        }
      }
    }

    if (totalReceived > 0) {
      console.log("");
      console.log("✅ Total USDC.e Received: $" + totalReceived.toFixed(2));
    } else {
      console.log("⚠️  No USDC.e transfer event found in transaction logs");
      console.log("   Check your balance manually on PolygonScan");
    }

    // Check final balance
    const usdcContract = new ethers.Contract(
      contracts.Collateral,
      ['function balanceOf(address account) view returns (uint256)'],
      provider
    );
    const finalBalance = await usdcContract.balanceOf(wallet.address);
    console.log("");
    console.log("Final USDC.e Balance:", ethers.formatUnits(finalBalance, 6));
    console.log("");

  } catch (error) {
    console.error("❌ Redemption failed:", error.message);
    if (error.reason) {
      console.error("Reason:", error.reason);
    }
    if (error.data) {
      console.error("Data:", error.data);
    }
    throw error;
  }
}

main().catch((error) => {
  console.error("\n❌ Error:", error.message);
  if (error.stack) {
    console.error(error.stack);
  }
  process.exit(1);
});
