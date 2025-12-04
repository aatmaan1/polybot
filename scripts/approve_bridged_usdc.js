const { ethers } = require('ethers');
const { getContracts } = require('@polymarket/order-utils');
const { getSecret } = require('../src/utils/config');
require('dotenv').config();
require('dotenv').config({ path: './config/secrets.env' });

// Polygon RPC endpoint
const POLYGON_RPC = 'https://polygon-rpc.com/';

// Bridged USDC.e contract address (what Polymarket exchange uses)
const USDC_BRIDGED = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174';

// USDC ABI (minimal - just approve function)
const USDC_ABI = [
  {
    constant: false,
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint256' }
    ],
    name: 'approve',
    outputs: [{ name: '', type: 'bool' }],
    type: 'function'
  },
  {
    constant: true,
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' }
    ],
    name: 'allowance',
    outputs: [{ name: '', type: 'uint256' }],
    type: 'function'
  },
  {
    constant: true,
    inputs: [{ name: 'account', type: 'address' }],
    name: 'balanceOf',
    outputs: [{ name: '', type: 'uint256' }],
    type: 'function'
  }
];

async function approveBridgedUSDC() {
  console.log('\n═══════════════════════════════════════════════════════════════════════');
  console.log('  APPROVE BRIDGED USDC.e ALLOWANCE FOR POLYMARKET');
  console.log('═══════════════════════════════════════════════════════════════════════\n');
  console.log('⚠️  NOTE: Polymarket exchange uses BRIDGED USDC.e, not native USDC');
  console.log('   You may need to swap native USDC to USDC.e to place orders.\n');

  try {
    // 1. Load private key
    const privateKey = getSecret('privateKey');
    if (!privateKey || privateKey.trim() === '') {
      throw new Error('PRIVATE_KEY not found in secrets. Please set PRIVATE_KEY in .env or config/secrets.env');
    }

    const cleanKey = privateKey.trim();
    if (!cleanKey.startsWith('0x') || cleanKey.length !== 66) {
      throw new Error(`Invalid PRIVATE_KEY format. Expected: 0x followed by 64 hex characters. Got: ${cleanKey.substring(0, 10)}...`);
    }

    // 2. Create provider and wallet
    console.log('1. Connecting to Polygon network...');
    const provider = new ethers.JsonRpcProvider(POLYGON_RPC);
    const wallet = new ethers.Wallet(cleanKey, provider);
    console.log(`   Wallet: ${wallet.address}\n`);

    // 3. Get Polymarket exchange contract address
    console.log('2. Getting Polymarket exchange contract address...');
    const contracts = getContracts(137); // Polygon chain ID
    const exchangeAddress = contracts.Exchange;
    console.log(`   Exchange Contract: ${exchangeAddress}`);
    console.log(`   Collateral Contract (USDC.e): ${contracts.Collateral}`);
    console.log(`   USDC.e Contract: ${USDC_BRIDGED}\n`);

    // 4. Check current balance
    console.log('3. Checking bridged USDC.e balance...');
    const usdcContract = new ethers.Contract(USDC_BRIDGED, USDC_ABI, provider);
    const balance = await usdcContract.balanceOf(wallet.address);
    const balanceFormatted = ethers.formatUnits(balance, 6);
    console.log(`   Balance: ${balanceFormatted} USDC.e\n`);

    if (balance === 0n) {
      console.warn('   ⚠️  WARNING: Your bridged USDC.e balance is 0!');
      console.warn('   Polymarket exchange requires USDC.e (bridged), not native USDC.');
      console.warn('   You may need to swap your native USDC to USDC.e first.\n');
    }

    // 5. Check current allowance
    console.log('4. Checking current allowance...');
    const currentAllowance = await usdcContract.allowance(wallet.address, exchangeAddress);
    const allowanceFormatted = ethers.formatUnits(currentAllowance, 6);
    console.log(`   Current Allowance: ${allowanceFormatted} USDC.e\n`);

    // 6. Calculate required allowance (use max uint256 for unlimited)
    const requiredAmount = ethers.MaxUint256; // Unlimited allowance
    const requiredAmountFormatted = 'Unlimited (MaxUint256)';

    if (currentAllowance >= requiredAmount || currentAllowance > ethers.parseUnits('1000000', 6)) {
      console.log('   ✅ Allowance is already sufficient!');
      console.log(`   Current: ${allowanceFormatted} USDC.e`);
      console.log(`   Required: ${requiredAmountFormatted}\n`);
      return;
    }

    // 7. Approve allowance
    console.log('5. Approving bridged USDC.e allowance...');
    console.log(`   Spender: ${exchangeAddress}`);
    console.log(`   Amount: ${requiredAmountFormatted}\n`);

    const usdcContractWithSigner = usdcContract.connect(wallet);
    const tx = await usdcContractWithSigner.approve(exchangeAddress, requiredAmount);
    
    console.log(`   Transaction Hash: ${tx.hash}`);
    console.log(`   Waiting for confirmation...\n`);

    const receipt = await tx.wait();
    
    console.log('   ✅ Allowance approved successfully!');
    console.log(`   Block Number: ${receipt.blockNumber}`);
    console.log(`   Gas Used: ${receipt.gasUsed.toString()}\n`);

    // 8. Verify new allowance
    console.log('6. Verifying new allowance...');
    const newAllowance = await usdcContract.allowance(wallet.address, exchangeAddress);
    const newAllowanceFormatted = ethers.formatUnits(newAllowance, 6);
    console.log(`   New Allowance: ${newAllowanceFormatted} USDC.e\n`);

    console.log('═══════════════════════════════════════════════════════════════════════');
    console.log('  ✅ SUCCESS');
    console.log('═══════════════════════════════════════════════════════════════════════\n');
    console.log('Your bridged USDC.e allowance has been approved.');
    if (balance === 0n) {
      console.log('\n⚠️  IMPORTANT: You still need bridged USDC.e balance to place orders.');
      console.log('   Consider swapping your native USDC to USDC.e using a DEX like QuickSwap.\n');
    } else {
      console.log('You can now place orders on Polymarket!\n');
    }

  } catch (error) {
    console.error('\n═══════════════════════════════════════════════════════════════════════');
    console.error('  ❌ ERROR DURING ALLOWANCE APPROVAL');
    console.error('═══════════════════════════════════════════════════════════════════════');
    console.error(error.message);
    if (error.transaction) {
      console.error('Transaction:', error.transaction);
    }
    if (error.receipt) {
      console.error('Receipt:', error.receipt);
    }
    process.exit(1);
  }
}

approveBridgedUSDC();




