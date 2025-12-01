#!/usr/bin/env node
/**
 * Redeem tokens using correct CTF contract
 * For positions placed on-chain directly (not through UI)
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
  }
];

// Known values from your transactions
const CONDITION_ID = "0xa31595259a117d1a7075edabb07f3e8becde31b3f9491352d5ec718603555724";
const AMOUNT = "10.0";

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
  console.log("\n🟣 Redeeming Exchange-Held Positions");
  console.log("Wallet:", wallet.address);
  console.log("CTF Contract:", CTF_CONTRACT);
  console.log("");

  console.log("Market: Bitcoin Up or Down - December 1, 3:30-3:45 AM ET");
  console.log("Status: RESOLVED (Outcome: UP)");
  console.log("Condition ID:", CONDITION_ID);
  console.log("Amount:", AMOUNT, "tokens");
  console.log("");

  // Check settlement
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

  // Get contracts
  const contracts = getContracts(137);
  const collateralToken = contracts.Collateral; // USDC.e
  const parentCollectionId = "0x0000000000000000000000000000000000000000000000000000000000000000";
  const indexSets = [1]; // UP outcome
  const amount = ethers.parseUnits(AMOUNT, 6);

  console.log("💰 Redeeming positions...");
  console.log("  Collateral Token:", collateralToken);
  console.log("  Condition ID:", CONDITION_ID);
  console.log("  Index Sets:", indexSets, "(UP)");
  console.log("  Amount:", AMOUNT, "tokens");
  console.log("");

  const ctf = new ethers.Contract(CTF_CONTRACT, CTF_ABI, wallet);
  
  try {
    const tx = await ctf.redeemPositions(
      collateralToken,
      parentCollectionId,
      CONDITION_ID,
      indexSets,
      amount,
      { gasLimit: 500000 }
    );
    
    console.log("✅ Transaction sent:", tx.hash);
    console.log("Waiting for confirmation...");
    
    const receipt = await tx.wait();
    console.log("✅ Transaction confirmed!");
    console.log("Block:", receipt.blockNumber);
    console.log("");
    
    // Check for USDC.e transfer
    const usdcAddress = collateralToken.toLowerCase();
    const transferSig = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
    
    let received = false;
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() === usdcAddress && log.topics[0] === transferSig) {
        const to = '0x' + log.topics[2].slice(26);
        const value = BigInt(log.data);
        if (to.toLowerCase() === wallet.address.toLowerCase()) {
          console.log("🎉 USDC.e Received:", ethers.formatUnits(value, 6));
          received = true;
        }
      }
    }
    
    if (received) {
      console.log("");
      console.log("✅✅✅ SUCCESS! Tokens redeemed!");
      console.log("View: https://polygonscan.com/tx/" + tx.hash);
    } else {
      console.log("⚠️  Transaction succeeded but no USDC.e transfer found");
      console.log("   Check your balance manually on PolygonScan");
    }
    
  } catch (error) {
    console.error("❌ Redemption failed:", error.message);
    if (error.reason) {
      console.error("Reason:", error.reason);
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
