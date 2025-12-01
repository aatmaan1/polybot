#!/usr/bin/env node
/**
 * Monitor condition settlement and automatically redeem once settled
 * Uses correct CTF contract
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

// Known values
const CONDITION_ID = "0xa31595259a117d1a7075edabb07f3e8becde31b3f9491352d5ec718603555724";
const AMOUNT = "10.0";

const CHECK_INTERVAL = 30000; // Check every 30 seconds
const MAX_CHECKS = 120; // Check for up to 60 minutes

const CTF_ABI = [
  {
    constant: true,
    inputs: [{ name: 'conditionId', type: 'bytes32' }],
    name: 'payoutDenominator',
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function'
  },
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
  }
];

async function checkSettlement() {
  const ctf = new ethers.Contract(CTF_CONTRACT, CTF_ABI, provider);
  
  try {
    const payoutDenom = await ctf.payoutDenominator(CONDITION_ID);
    return { settled: payoutDenom === 1n, payoutDenom };
  } catch (error) {
    return { settled: false, error: error.message };
  }
}

async function redeem() {
  const contracts = getContracts(137);
  const collateralToken = contracts.Collateral;
  const parentCollectionId = "0x0000000000000000000000000000000000000000000000000000000000000000";
  const indexSets = [1]; // UP outcome
  const amount = ethers.parseUnits(AMOUNT, 6);
  
  const ctf = new ethers.Contract(CTF_CONTRACT, CTF_ABI, wallet);
  
  console.log("💰 Redeeming positions...");
  console.log("  Condition ID:", CONDITION_ID);
  console.log("  Index Sets:", indexSets, "(UP)");
  console.log("  Amount:", AMOUNT, "tokens");
  console.log("");
  
  const tx = await ctf.redeemPositions(
    collateralToken,
    parentCollectionId,
    CONDITION_ID,
    indexSets,
    amount,
    { gasLimit: 500000 }
  );
  
  console.log("Transaction sent:", tx.hash);
  
  const receipt = await tx.wait();
  
  console.log("");
  console.log("═══════════════════════════════════════════════════════════════════════");
  console.log("  ✅✅✅ REDEMPTION SUCCESSFUL! ✅✅✅");
  console.log("═══════════════════════════════════════════════════════════════════════");
  console.log("");
  console.log("Transaction Details:");
  console.log("  Hash:", receipt.transactionHash || receipt.hash || tx.hash);
  console.log("  Block:", receipt.blockNumber);
  console.log("  Gas Used:", receipt.gasUsed.toString());
  console.log("");
  
  // Check for USDC.e transfer
  const usdcAddress = collateralToken.toLowerCase();
  const transferSig = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  
  let totalReceived = 0;
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() === usdcAddress && log.topics[0] === transferSig) {
      const to = '0x' + log.topics[2].slice(26);
      const value = BigInt(log.data);
      const valueFormatted = parseFloat(ethers.formatUnits(value, 6));
      
      if (to.toLowerCase() === wallet.address.toLowerCase()) {
        totalReceived += valueFormatted;
      }
    }
  }
  
  if (totalReceived > 0) {
    console.log("🎉 USDC.e Received!");
    console.log(`  Total amount: $${totalReceived.toFixed(2)} USDC.e`);
    console.log("");
  }
  
  // Check final balance
  const usdcContract = new ethers.Contract(
    collateralToken,
    ['function balanceOf(address account) view returns (uint256)'],
    provider
  );
  const finalBalance = await usdcContract.balanceOf(wallet.address);
  console.log("Final USDC.e Balance:", ethers.formatUnits(finalBalance, 6));
  console.log("");
  
  return true;
}

async function main() {
  console.log("\n🟣 Monitoring Condition Settlement");
  console.log("Wallet:", wallet.address);
  console.log("CTF Contract:", CTF_CONTRACT);
  console.log("Condition ID:", CONDITION_ID);
  console.log("");
  console.log(`Checking every ${CHECK_INTERVAL / 1000} seconds...`);
  console.log(`Will check up to ${MAX_CHECKS} times (${MAX_CHECKS * CHECK_INTERVAL / 60000} minutes)`);
  console.log("Press Ctrl+C to stop\n");
  
  let checkCount = 0;
  
  const interval = setInterval(async () => {
    checkCount++;
    const now = new Date().toLocaleTimeString();
    
    try {
      const status = await checkSettlement();
      
      if (status.error) {
        console.log(`[${now}] Check ${checkCount}: Error - ${status.error}`);
        return;
      }
      
      if (status.settled) {
        console.log(`[${now}] ✅ Condition is SETTLED! (payoutDenominator = 1)`);
        console.log("");
        clearInterval(interval);
        
        // Redeem immediately
        try {
          await redeem();
        } catch (error) {
          console.error("❌ Redemption failed:", error.message);
        }
        
        process.exit(0);
      } else {
        console.log(`[${now}] Check ${checkCount}: Not settled yet (payoutDenominator = ${status.payoutDenom?.toString() || '0'})`);
      }
      
      if (checkCount >= MAX_CHECKS) {
        console.log("\n⏰ Maximum checks reached. Stopping monitor.");
        clearInterval(interval);
        process.exit(0);
      }
    } catch (error) {
      console.log(`[${now}] Check ${checkCount}: Error - ${error.message}`);
    }
  }, CHECK_INTERVAL);
  
  // Also check immediately
  const initialStatus = await checkSettlement();
  if (initialStatus.settled) {
    console.log("✅ Condition is already settled!");
    clearInterval(interval);
    await redeem();
    process.exit(0);
  } else {
    console.log("⏳ Condition not settled yet. Monitoring...\n");
  }
  
  // Handle graceful shutdown
  process.on('SIGINT', () => {
    console.log('\n\n👋 Stopping monitor...');
    clearInterval(interval);
    process.exit(0);
  });
}

main().catch((error) => {
  console.error("\n❌ Error:", error.message);
  if (error.stack) {
    console.error(error.stack);
  }
  process.exit(1);
});
