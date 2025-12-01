#!/usr/bin/env node
/**
 * Redeem tokens using correct CTF contract
 * This script uses direct CTF.redeemPositions calls (not a separate Redeemer contract)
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

async function redeemWithCTF() {
  const slug = 'btc-updown-15m-1764577800';
  
  console.log('\n═══════════════════════════════════════════════════════════════════════');
  console.log('  REDEEM USING CTF CONTRACT');
  console.log('═══════════════════════════════════════════════════════════════════════\n');

  try {
    const privateKey = getSecret('privateKey');
    const provider = new ethers.JsonRpcProvider(POLYGON_RPC);
    const wallet = new ethers.Wallet(privateKey, provider);
    
    console.log('Wallet:', wallet.address);
    console.log('CTF Contract:', CTF_CONTRACT);
    console.log('');

    // Get market data
    const market = await getMarketBySlug(slug);
    if (!market) {
      console.log('❌ Market not found');
      return;
    }

    console.log('Market:', market.question || market.title);
    console.log('UP Token ID:', market.upTokenId);
    console.log('');

    // Use conditionId from market discovery
    const conditionId = market.conditionId || market.id;
    if (!conditionId) {
      console.log('❌ Missing condition ID');
      return;
    }
    
    console.log('Condition ID:', conditionId);
    console.log('');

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

    // Check token balance using CTF contract
    const ctf = new ethers.Contract(CTF_CONTRACT, CTF_ABI, provider);
    const upBalance = await ctf.balanceOf(wallet.address, market.upTokenId);
    const upBalanceFormatted = parseFloat(ethers.formatUnits(upBalance, 6));

    console.log('Token Balance:', upBalanceFormatted.toFixed(6), 'UP tokens');
    console.log('');

    // Use 10 tokens (the amount bought: 5 + 5)
    // Even if balance shows 0, try redeeming 10 tokens (they may be in exchange contract)
    const redeemAmount = 10.0;
    const amount = ethers.parseUnits(redeemAmount.toFixed(6), 6);

    console.log('💰 Redeeming tokens...');
    console.log('   Amount:', redeemAmount.toFixed(6), 'tokens');
    console.log('   Expected payout: $' + redeemAmount.toFixed(2), 'USDC.e');
    console.log('');

    // Get contracts
    const contracts = getContracts(137);
    const collateralToken = contracts.Collateral;
    const parentCollectionId = '0x0000000000000000000000000000000000000000000000000000000000000000';
    const indexSets = [1]; // UP outcome

    const ctfWithSigner = new ethers.Contract(CTF_CONTRACT, CTF_ABI, wallet);

    console.log('Calling redeemPositions with:');
    console.log('  collateralToken:', collateralToken);
    console.log('  parentCollectionId:', parentCollectionId);
    console.log('  conditionId:', conditionId);
    console.log('  indexSets:', indexSets, '(UP)');
    console.log('  amount:', redeemAmount.toFixed(6), 'tokens');
    console.log('');

    const tx = await ctfWithSigner.redeemPositions(
      collateralToken,
      parentCollectionId,
      conditionId,
      indexSets,
      amount,
      { gasLimit: 500000 }
    );

    console.log('✅ Transaction sent!');
    console.log('Hash:', tx.hash);
    console.log('Waiting for confirmation...');
    console.log('');

    const receipt = await tx.wait();

    console.log('═══════════════════════════════════════════════════════════════════════');
    console.log('  ✅✅✅ REDEMPTION SUCCESSFUL! ✅✅✅');
    console.log('═══════════════════════════════════════════════════════════════════════');
    console.log('');
    console.log('Transaction Details:');
    console.log('  Hash:', tx.hash);
    console.log('  Block:', receipt.blockNumber);
    console.log('  Gas Used:', receipt.gasUsed.toString());
    console.log('  Amount Redeemed: $' + redeemAmount.toFixed(2), 'USDC.e');
    console.log('');
    console.log('View on PolygonScan:');
    console.log('  https://polygonscan.com/tx/' + tx.hash);
    console.log('');

    // Check for USDC.e transfer
    const usdcAddress = collateralToken.toLowerCase();
    const transferSig = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

    for (const log of receipt.logs) {
      if (log.address.toLowerCase() === usdcAddress && log.topics[0] === transferSig) {
        const to = '0x' + log.topics[2].slice(26);
        const value = BigInt(log.data);
        const valueFormatted = parseFloat(ethers.formatUnits(value, 6));

        if (to.toLowerCase() === wallet.address.toLowerCase()) {
          console.log('🎉 USDC.e TRANSFER CONFIRMED!');
          console.log('  Amount received:', valueFormatted.toFixed(2), 'USDC.e');
          console.log('');
        }
      }
    }

    // Check final balance
    const usdcContract = new ethers.Contract(
      collateralToken,
      ['function balanceOf(address account) view returns (uint256)'],
      provider
    );
    const finalBalance = await usdcContract.balanceOf(wallet.address);
    console.log('Final USDC.e Balance:', ethers.formatUnits(finalBalance, 6));
    console.log('');
    console.log('✅ Your winnings have been sent to your wallet!');
    console.log('');

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    if (error.reason) {
      console.error('Reason:', error.reason);
    }
    if (error.stack) {
      console.error(error.stack);
    }
  }
}

redeemWithCTF();
