const { ethers } = require('ethers');
const { getContracts } = require('@polymarket/order-utils');
const { getSecret } = require('../src/utils/config');
require('dotenv').config();
require('dotenv').config({ path: './config/secrets.env' });

// Polygon RPC endpoint
const POLYGON_RPC = 'https://polygon-rpc.com/';

// USDC contract addresses on Polygon
const USDC_NATIVE = '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359'; // Native USDC (correct)
const USDC_BRIDGED = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174'; // USDC.e (bridged, deprecated)
const USDC_ADDRESS = USDC_NATIVE; // Use native USDC by default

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
  },
  {
    constant: true,
    inputs: [],
    name: 'decimals',
    outputs: [{ name: '', type: 'uint8' }],
    type: 'function'
  }
];

async function approveAllowance() {
  console.log('\n═══════════════════════════════════════════════════════════════════════');
  console.log('  APPROVE USDC ALLOWANCE FOR POLYMARKET');
  console.log('═══════════════════════════════════════════════════════════════════════\n');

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
    console.log(`   USDC Contract (Native): ${USDC_NATIVE}`);
    console.log(`   USDC Contract (Bridged): ${USDC_BRIDGED}\n`);

    // 4. Check current balance
    console.log('3. Checking USDC balance...');
    const usdcContract = new ethers.Contract(USDC_ADDRESS, USDC_ABI, provider);
    let decimals;
    try {
      decimals = await usdcContract.decimals();
    } catch (e) {
      // USDC on Polygon uses 6 decimals
      decimals = 6;
      console.log('   Using default decimals: 6 (USDC standard)\n');
    }
    const balance = await usdcContract.balanceOf(wallet.address);
    const balanceFormatted = ethers.formatUnits(balance, decimals);
    console.log(`   Raw Balance: ${balance.toString()}`);
    console.log(`   Balance: ${balanceFormatted} USDC\n`);

    if (balance === 0n) {
      console.warn('   ⚠️  WARNING: Your USDC balance is 0!');
      console.warn('   You need USDC to place orders on Polymarket.\n');
    }

    // 5. Check current allowance
    console.log('4. Checking current allowance...');
    const currentAllowance = await usdcContract.allowance(wallet.address, exchangeAddress);
    const allowanceFormatted = ethers.formatUnits(currentAllowance, decimals);
    console.log(`   Current Allowance: ${allowanceFormatted} USDC`);
    console.log(`   Using Contract: ${USDC_ADDRESS}\n`);

    // 6. Calculate required allowance (use max uint256 for unlimited)
    const requiredAmount = ethers.MaxUint256; // Unlimited allowance
    const requiredAmountFormatted = 'Unlimited (MaxUint256)';

    if (currentAllowance >= requiredAmount || currentAllowance > ethers.parseUnits('1000000', decimals)) {
      console.log('   ✅ Allowance is already sufficient!');
      console.log(`   Current: ${allowanceFormatted} USDC`);
      console.log(`   Required: ${requiredAmountFormatted}\n`);
      return;
    }

    // 7. Approve allowance for native USDC
    console.log('5. Approving USDC allowance...');
    console.log(`   Spender: ${exchangeAddress}`);
    console.log(`   Amount: ${requiredAmountFormatted}`);
    console.log(`   Contract: ${USDC_ADDRESS}\n`);

    const usdcContractWithSigner = usdcContract.connect(wallet);
    const tx = await usdcContractWithSigner.approve(exchangeAddress, requiredAmount);
    
    console.log(`   Transaction Hash: ${tx.hash}`);
    console.log(`   Waiting for confirmation...\n`);

    const receipt = await tx.wait();
    
    console.log('   ✅ Allowance approved successfully!');
    console.log(`   Block Number: ${receipt.blockNumber}`);
    console.log(`   Gas Used: ${receipt.gasUsed.toString()}\n`);

    // 8. Also approve bridged USDC.e if needed (some exchanges still use it)
    console.log('6. Checking if bridged USDC.e approval is needed...');
    const usdcBridgedContract = new ethers.Contract(USDC_BRIDGED, USDC_ABI, provider);
    const bridgedBalance = await usdcBridgedContract.balanceOf(wallet.address);
    const bridgedAllowance = await usdcBridgedContract.allowance(wallet.address, exchangeAddress);
    
    if (bridgedBalance > 0n || bridgedAllowance === 0n) {
      console.log('   Approving bridged USDC.e as well...');
      const bridgedContractWithSigner = usdcBridgedContract.connect(wallet);
      const tx2 = await bridgedContractWithSigner.approve(exchangeAddress, requiredAmount);
      console.log(`   Transaction Hash: ${tx2.hash}`);
      await tx2.wait();
      console.log('   ✅ Bridged USDC.e allowance approved!\n');
    } else {
      console.log('   Bridged USDC.e allowance already sufficient.\n');
    }

    // 9. Verify new allowance
    console.log('7. Verifying new allowance...');
    const newAllowance = await usdcContract.allowance(wallet.address, exchangeAddress);
    const newAllowanceFormatted = ethers.formatUnits(newAllowance, decimals);
    console.log(`   Native USDC Allowance: ${newAllowanceFormatted} USDC`);
    
    const newBridgedAllowance = await usdcBridgedContract.allowance(wallet.address, exchangeAddress);
    const newBridgedAllowanceFormatted = ethers.formatUnits(newBridgedAllowance, 6);
    console.log(`   Bridged USDC.e Allowance: ${newBridgedAllowanceFormatted} USDC.e\n`);

    console.log('═══════════════════════════════════════════════════════════════════════');
    console.log('  ✅ SUCCESS');
    console.log('═══════════════════════════════════════════════════════════════════════\n');
    console.log('Your USDC allowance has been approved.');
    console.log('You can now place orders on Polymarket!\n');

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

approveAllowance();

