#!/usr/bin/env node
/**
 * Monitor market resolution and automatically redeem tokens when resolved
 * Run this script and it will check periodically until market resolves
 */

const { exec } = require('child_process');
const path = require('path');

const CHECK_INTERVAL = 60000; // Check every 60 seconds
const MAX_CHECKS = 60; // Check for up to 60 minutes

let checkCount = 0;

function runCheck() {
  return new Promise((resolve) => {
    const scriptPath = path.join(__dirname, 'check_and_redeem.js');
    const child = exec(`node ${scriptPath}`, (error, stdout, stderr) => {
      if (error) {
        console.error('Error:', error.message);
      }
      resolve();
    });
    
    child.stdout.on('data', (data) => {
      process.stdout.write(data);
    });
    
    child.stderr.on('data', (data) => {
      process.stderr.write(data);
    });
  });
}

async function monitorAndRedeem() {
  console.log('🔄 Starting market resolution monitor...');
  console.log(`   Checking every ${CHECK_INTERVAL / 1000} seconds`);
  console.log(`   Will check up to ${MAX_CHECKS} times (${MAX_CHECKS * CHECK_INTERVAL / 60000} minutes)`);
  console.log('   Press Ctrl+C to stop\n');

  // Run immediately
  await runCheck();

  const interval = setInterval(async () => {
    checkCount++;
    console.log(`\n[Check ${checkCount}/${MAX_CHECKS}] ${new Date().toLocaleTimeString()}`);
    console.log('─'.repeat(70));
    
    await runCheck();
    
    if (checkCount >= MAX_CHECKS) {
      console.log('\n⏰ Maximum checks reached. Stopping monitor.');
      clearInterval(interval);
      process.exit(0);
    }
  }, CHECK_INTERVAL);

  // Handle graceful shutdown
  process.on('SIGINT', () => {
    console.log('\n\n👋 Stopping monitor...');
    clearInterval(interval);
    process.exit(0);
  });
}

monitorAndRedeem().catch(console.error);
