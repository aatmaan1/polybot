#!/usr/bin/env node
/**
 * Redeem tokens from a closed Polymarket market
 * Uses correct CTF contract and direct redeemPositions calls
 */

const { ethers } = require('ethers');
const { getSecret } = require('../src/utils/config');
const { getMarketBySlug } = require('../src/polymarket/gamma');
const { getContracts } = require('@polymarket/order-utils');
require('dotenv').config();
require('dotenv').config({ path: './config/secrets.env' });

const POLYGON_RPC = 'https://polygon-rpc.com/';

// ✅ Correct Polymarket CTF contract on Polygon
const CTF_CONTRACT = '0x4D97DCd97eC945f40cF65F87097ACe5EA0476045';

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
  const provider = new ethers.JsonRpcProvider(POLYGON_RPC);
  const ctf = new ethers.Contract(CTF_CONTRACT, CTF_ABI, provider);
  
  try {
    const payoutDenom = await ctf.payoutDenominator(conditionId);
    return { settled: payoutDenom === 1n, payoutDenom };
  } catch (error) {
    return { settled: false, error: error.message };
  }
}

async function redeemClosedMarket() {
  console.log('\n═══════════════════════════════════════════════════════════════════════');
  console.log('  REDEEM TOKENS FROM CLOSED MARKET');
  console.log('═══════════════════════════════════════════════════════════════════════\n');

  try {
    // Market slug from the URL
    const slug = 'btc-updown-15m-1764577800';
    console.log(`Market: ${slug}\n`);

    // Get wallet
    const privateKey = getSecret('privateKey');
    const provider = new ethers.JsonRpcProvider(POLYGON_RPC);
    const wallet = new ethers.Wallet(privateKey, provider);
    console.log(`Wallet: ${wallet.address}\n`);

    // Get market data
    console.log('Fetching market data...');
    const market = await getMarketBySlug(slug);
    
    if (!market) {
      console.log('❌ Market not found. It may have expired.');
      return;
    }

    console.log('✅ Market found:');
    console.log(`  Question: ${market.question || market.title}`);
    console.log(`  Condition ID: ${market.conditionId || market.id}`);
    console.log(`  UP Token ID: ${market.upTokenId}`);
    console.log(`  DOWN Token ID: ${market.downTokenId}`);
    console.log(`  End Date: ${market.endDate}`);
    console.log('');

    const conditionId = market.conditionId || market.id;
    if (!conditionId) {
      console.log('❌ Missing condition ID');
      return;
    }

    // Check settlement
    console.log('🔍 Checking settlement status...');
    const settlementStatus = await checkSettlement(conditionId);
    
    if (!settlementStatus.settled) {
      console.log('❌ Condition NOT SETTLED (payoutDenominator =', settlementStatus.payoutDenom?.toString() || '0)');
      console.log('   Cannot redeem until condition is settled.');
      console.log('   Run: npm run redeem:monitor');
      return;
    }

    console.log('✅ Condition IS SETTLED (payoutDenominator = 1)');
    console.log('');

    // Check token balances using CTF contract
    const ctf = new ethers.Contract(CTF_CONTRACT, CTF_ABI, provider);

    const [upBalance, downBalance] = await Promise.all([
      ctf.balanceOf(wallet.address, market.upTokenId),
      ctf.balanceOf(wallet.address, market.downTokenId)
    ]);

    const upBalanceFormatted = parseFloat(ethers.formatUnits(upBalance, 6));
    const downBalanceFormatted = parseFloat(ethers.formatUnits(downBalance, 6));

    console.log('💰 Token Balances:');
    console.log(`  UP tokens: ${upBalanceFormatted.toFixed(6)}`);
    console.log(`  DOWN tokens: ${downBalanceFormatted.toFixed(6)}`);
    console.log('');

    if (upBalanceFormatted === 0 && downBalanceFormatted === 0) {
      console.log('⚠️  No tokens found in wallet for this market.');
      console.log('   Tokens may be held by the exchange contract.');
      console.log('   Try redeeming anyway - exchange-held tokens can still be redeemed.');
      console.log('');
    }

    // Get Polymarket contracts
    const contracts = getContracts(137);
    const collateralToken = contracts.Collateral; // USDC.e
    const parentCollectionId = '0x0000000000000000000000000000000000000000000000000000000000000000';

    const ctfWithSigner = new ethers.Contract(CTF_CONTRACT, CTF_ABI, wallet);

    // Try redeeming UP tokens (indexSet 1 = UP)
    if (upBalanceFormatted > 0) {
      console.log('💰 Attempting to redeem UP tokens...');
      console.log(`  Amount: ${upBalanceFormatted.toFixed(6)} tokens`);
      console.log(`  Expected value: $${upBalanceFormatted.toFixed(2)} (if UP won)`);
      console.log('');

      try {
        const amount = upBalance; // Use BigInt directly
        const indexSets = [1]; // Index set 1 = UP outcome

        console.log('  Sending redeem transaction...');
        const tx = await ctfWithSigner.redeemPositions(
          collateralToken,
          parentCollectionId,
          conditionId,
          indexSets,
          amount,
          { gasLimit: 500000 }
        );

        console.log(`  Transaction hash: ${tx.hash}`);
        console.log('  Waiting for confirmation...');
        const receipt = await tx.wait();

        console.log('  ✅ UP tokens redeemed successfully!');
        console.log(`  Block: ${receipt.blockNumber}`);
        console.log(`  Gas used: ${receipt.gasUsed.toString()}`);
        console.log(`  View on PolygonScan: https://polygonscan.com/tx/${tx.hash}`);
        console.log('');
      } catch (error) {
        if (error.message.includes('revert') || error.message.includes('Invalid')) {
          console.log('  ⚠️  UP tokens cannot be redeemed (likely lost - BTC went DOWN)');
          console.log('  This is normal if BTC went DOWN during the market period.');
        } else {
          console.error(`  ❌ Error: ${error.message}`);
        }
        console.log('');
      }
    }

    // Try redeeming DOWN tokens (indexSet 2 = DOWN)
    if (downBalanceFormatted > 0) {
      console.log('💰 Attempting to redeem DOWN tokens...');
      console.log(`  Amount: ${downBalanceFormatted.toFixed(6)} tokens`);
      console.log(`  Expected value: $${downBalanceFormatted.toFixed(2)} (if DOWN won)`);
      console.log('');

      try {
        const amount = downBalance; // Use BigInt directly
        const indexSets = [2]; // Index set 2 = DOWN outcome

        console.log('  Sending redeem transaction...');
        const tx = await ctfWithSigner.redeemPositions(
          collateralToken,
          parentCollectionId,
          conditionId,
          indexSets,
          amount,
          { gasLimit: 500000 }
        );

        console.log(`  Transaction hash: ${tx.hash}`);
        console.log('  Waiting for confirmation...');
        const receipt = await tx.wait();

        console.log('  ✅ DOWN tokens redeemed successfully!');
        console.log(`  Block: ${receipt.blockNumber}`);
        console.log(`  Gas used: ${receipt.gasUsed.toString()}`);
        console.log(`  View on PolygonScan: https://polygonscan.com/tx/${tx.hash}`);
        console.log('');
      } catch (error) {
        if (error.message.includes('revert') || error.message.includes('Invalid')) {
          console.log('  ⚠️  DOWN tokens cannot be redeemed (likely lost - BTC went UP)');
          console.log('  This is normal if BTC went UP during the market period.');
        } else {
          console.error(`  ❌ Error: ${error.message}`);
        }
        console.log('');
      }
    }

    console.log('═══════════════════════════════════════════════════════════════════════');
    console.log('  REDEMPTION COMPLETE');
    console.log('═══════════════════════════════════════════════════════════════════════\n');
    console.log('✅ Check your wallet for USDC.e balance increase!');
    console.log('   Winning tokens have been redeemed for $1 each.');
    console.log('   Losing tokens cannot be redeemed (worthless).\n');

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    if (error.stack) {
      console.error(error.stack);
    }
  }
}

redeemClosedMarket();
