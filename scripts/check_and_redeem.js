#!/usr/bin/env node
/**
 * Check market resolution and redeem tokens if resolved
 * This script checks periodically and redeems when market resolves
 */

const { ethers } = require('ethers');
const { getSecret } = require('../src/utils/config');
const { getMarketBySlug } = require('../src/polymarket/gamma');
const { getContracts } = require('@polymarket/order-utils');
const axios = require('axios');
require('dotenv').config();
require('dotenv').config({ path: './config/secrets.env' });

const POLYGON_RPC = 'https://polygon-rpc.com/';
const ERC1155_CONTRACT = '0x2953399124F0cBB46d2CbACD8A89cF0599974963';
const CONDITIONAL_TOKEN_CONTRACT = '0x4D97DCd97eC945f40CF65A8707652635c8D9f906';

const CONDITIONAL_TOKEN_ABI = [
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
    inputs: [
      { name: 'account', type: 'address' },
      { name: 'id', type: 'uint256' }
    ],
    name: 'balanceOf',
    outputs: [{ name: '', type: 'uint256' }],
    type: 'function'
  }
];

async function checkAndRedeem() {
  const slug = 'btc-updown-15m-1764577800';
  
  console.log('\n═══════════════════════════════════════════════════════════════════════');
  console.log('  CHECK MARKET RESOLUTION & REDEEM TOKENS');
  console.log('═══════════════════════════════════════════════════════════════════════\n');

  try {
    // Get wallet
    const privateKey = getSecret('privateKey');
    const provider = new ethers.JsonRpcProvider(POLYGON_RPC);
    const wallet = new ethers.Wallet(privateKey, provider);
    console.log(`Wallet: ${wallet.address}\n`);

    // Get market data
    console.log('Fetching market data...');
    const market = await getMarketBySlug(slug);
    
    if (!market) {
      console.log('❌ Market not found');
      return;
    }

    console.log('✅ Market:', market.question || market.title);
    console.log(`   Condition ID: ${market.conditionId || market.id}`);
    console.log(`   UP Token ID: ${market.upTokenId}`);
    console.log(`   DOWN Token ID: ${market.downTokenId}`);
    console.log('');

    // Check market resolution
    console.log('🔍 Checking market resolution...');
    let resolved = false;
    let outcome = null;
    
    try {
      const response = await axios.get('https://gamma-api.polymarket.com/markets', {
        params: { slug: slug }
      });
      
      if (response.data && response.data.length > 0) {
        const marketData = response.data[0];
        resolved = marketData.resolved || false;
        outcome = marketData.outcome || marketData.resolution;
        
        console.log(`   Resolved: ${resolved}`);
        console.log(`   Outcome: ${outcome || 'Pending'}`);
        console.log('');
      }
    } catch (error) {
      console.log('   Could not fetch resolution status');
    }

    if (!resolved) {
      console.log('⚠️  Market not yet resolved.');
      console.log('   Tokens cannot be redeemed until market resolves.');
      console.log('   Please wait for Polymarket to resolve the outcome.\n');
      return;
    }

    console.log('✅ Market is resolved!');
    console.log(`   Outcome: ${outcome}\n`);

    // Check token balances
    console.log('💰 Checking token balances...');
    const erc1155Contract = new ethers.Contract(
      ERC1155_CONTRACT,
      ['function balanceOf(address account, uint256 id) view returns (uint256)'],
      provider
    );

    const [upBalance, downBalance] = await Promise.all([
      erc1155Contract.balanceOf(wallet.address, market.upTokenId),
      erc1155Contract.balanceOf(wallet.address, market.downTokenId)
    ]);

    const upBalanceFormatted = parseFloat(ethers.formatUnits(upBalance, 6));
    const downBalanceFormatted = parseFloat(ethers.formatUnits(downBalance, 6));

    console.log(`   UP tokens: ${upBalanceFormatted.toFixed(6)}`);
    console.log(`   DOWN tokens: ${downBalanceFormatted.toFixed(6)}`);
    console.log('');

    if (upBalanceFormatted === 0 && downBalanceFormatted === 0) {
      console.log('⚠️  No tokens found in wallet.');
      console.log('   This could mean:');
      console.log('   1. Tokens were already redeemed');
      console.log('   2. Tokens are held in a different contract');
      console.log('   3. Orders were not fully filled');
      console.log('');
      return;
    }

    // Determine which tokens are winners
    const isUpWinner = outcome === 'UP' || outcome === 'Yes';
    const isDownWinner = outcome === 'DOWN' || outcome === 'No';

    console.log('🎯 Determining winning tokens...');
    if (isUpWinner) {
      console.log('   ✅ UP tokens are winners (BTC went UP)');
      console.log('   ❌ DOWN tokens are losers (worthless)');
    } else if (isDownWinner) {
      console.log('   ❌ UP tokens are losers (worthless)');
      console.log('   ✅ DOWN tokens are winners (BTC went DOWN)');
    } else {
      console.log('   ⚠️  Could not determine outcome');
    }
    console.log('');

    // Get contracts
    const contracts = getContracts(137);
    const collateralAddress = contracts.Collateral;
    const conditionIdBytes32 = ethers.zeroPadValue(market.conditionId || market.id, 32);

    const conditionalTokenContract = new ethers.Contract(
      CONDITIONAL_TOKEN_CONTRACT,
      CONDITIONAL_TOKEN_ABI,
      wallet
    );

    let redeemed = false;

    // Redeem UP tokens if they're winners
    if (isUpWinner && upBalanceFormatted > 0) {
      console.log('💰 Redeeming UP tokens...');
      console.log(`   Amount: ${upBalanceFormatted.toFixed(6)} tokens`);
      console.log(`   Expected value: $${upBalanceFormatted.toFixed(2)}`);
      console.log('');

      try {
        const amount = ethers.parseUnits(upBalanceFormatted.toFixed(6), 6);
        const indexSets = [1]; // Index set 1 = UP outcome

        console.log('   Sending redeem transaction...');
        const tx = await conditionalTokenContract.redeemPositions(
          collateralAddress,
          '0x0000000000000000000000000000000000000000000000000000000000000000',
          conditionIdBytes32,
          indexSets,
          amount
        );

        console.log(`   Transaction hash: ${tx.hash}`);
        console.log('   Waiting for confirmation...');
        const receipt = await tx.wait();

        console.log('   ✅ UP tokens redeemed successfully!');
        console.log(`   Block: ${receipt.blockNumber}`);
        console.log(`   Gas used: ${receipt.gasUsed.toString()}`);
        console.log(`   View: https://polygonscan.com/tx/${tx.hash}`);
        console.log('');
        redeemed = true;
      } catch (error) {
        console.error(`   ❌ Error: ${error.message}`);
        if (error.reason) {
          console.error(`   Reason: ${error.reason}`);
        }
        console.log('');
      }
    }

    // Redeem DOWN tokens if they're winners
    if (isDownWinner && downBalanceFormatted > 0) {
      console.log('💰 Redeeming DOWN tokens...');
      console.log(`   Amount: ${downBalanceFormatted.toFixed(6)} tokens`);
      console.log(`   Expected value: $${downBalanceFormatted.toFixed(2)}`);
      console.log('');

      try {
        const amount = ethers.parseUnits(downBalanceFormatted.toFixed(6), 6);
        const indexSets = [2]; // Index set 2 = DOWN outcome

        console.log('   Sending redeem transaction...');
        const tx = await conditionalTokenContract.redeemPositions(
          collateralAddress,
          '0x0000000000000000000000000000000000000000000000000000000000000000',
          conditionIdBytes32,
          indexSets,
          amount
        );

        console.log(`   Transaction hash: ${tx.hash}`);
        console.log('   Waiting for confirmation...');
        const receipt = await tx.wait();

        console.log('   ✅ DOWN tokens redeemed successfully!');
        console.log(`   Block: ${receipt.blockNumber}`);
        console.log(`   Gas used: ${receipt.gasUsed.toString()}`);
        console.log(`   View: https://polygonscan.com/tx/${tx.hash}`);
        console.log('');
        redeemed = true;
      } catch (error) {
        console.error(`   ❌ Error: ${error.message}`);
        if (error.reason) {
          console.error(`   Reason: ${error.reason}`);
        }
        console.log('');
      }
    }

    if (!redeemed) {
      if (isUpWinner && upBalanceFormatted === 0) {
        console.log('⚠️  UP tokens are winners but balance is 0.');
      } else if (isDownWinner && downBalanceFormatted === 0) {
        console.log('⚠️  DOWN tokens are winners but balance is 0.');
      }
    }

    console.log('═══════════════════════════════════════════════════════════════════════');
    if (redeemed) {
      console.log('  ✅ REDEMPTION COMPLETE');
      console.log('  Check your USDC.e balance - tokens have been redeemed!');
    } else {
      console.log('  ⚠️  NO REDEMPTION POSSIBLE');
      console.log('  Either tokens are already redeemed or market outcome is unclear.');
    }
    console.log('═══════════════════════════════════════════════════════════════════════\n');

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    if (error.stack) {
      console.error(error.stack);
    }
  }
}

checkAndRedeem();




