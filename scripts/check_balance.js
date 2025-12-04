#!/usr/bin/env node
/**
 * Check Wallet Balance and Positions
 * 
 * Shows USDC.e balance and all token positions
 * 
 * Usage: node scripts/check_balance.js
 *    or: npm run balance
 */

const { ethers } = require('ethers');
const { getSecret } = require('../src/utils/config');

const POLYGON_RPC = 'https://polygon-rpc.com';
const USDC_E_CONTRACT = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174'; // USDC.e on Polygon
const CTF_CONTRACT = '0x4D97DCd97eC945f40cF65F87097ACe5EA0476045';

const ERC20_ABI = [
  'function balanceOf(address) view returns (uint256)',
  'function decimals() view returns (uint8)'
];

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  red: '\x1b[31m'
};

async function checkBalance() {
  console.log(`\n${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}  WALLET BALANCE CHECK${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);

  try {
    const privateKey = getSecret('privateKey');
    if (!privateKey) throw new Error('PRIVATE_KEY not found');

    const provider = new ethers.JsonRpcProvider(POLYGON_RPC);
    const wallet = new ethers.Wallet(privateKey, provider);

    console.log(`${colors.bright}Wallet:${colors.reset} ${wallet.address}\n`);

    // Get MATIC balance
    const maticBalance = await provider.getBalance(wallet.address);
    const maticFormatted = parseFloat(ethers.formatEther(maticBalance)).toFixed(4);
    console.log(`${colors.cyan}MATIC:${colors.reset}   ${maticFormatted} MATIC`);

    // Get USDC.e balance
    const usdcContract = new ethers.Contract(USDC_E_CONTRACT, ERC20_ABI, provider);
    const usdcBalance = await usdcContract.balanceOf(wallet.address);
    const usdcDecimals = await usdcContract.decimals();
    const usdcFormatted = parseFloat(ethers.formatUnits(usdcBalance, usdcDecimals)).toFixed(2);
    console.log(`${colors.green}USDC.e:${colors.reset}  $${usdcFormatted}`);

    console.log(`\n${colors.bright}${colors.cyan}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);

  } catch (error) {
    console.error(`${colors.red}Error: ${error.message}${colors.reset}`);
    process.exit(1);
  }
}

checkBalance().then(() => process.exit(0));




