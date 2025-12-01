#!/usr/bin/env node
/**
 * Script to create or derive API credentials for Polymarket CLOB
 * This generates the API key, secret, and passphrase needed for L2 authentication
 */

const { ClobClient } = require('@polymarket/clob-client');
const { Wallet } = require('ethers');
const { getSecret } = require('../src/utils/config');
const fs = require('fs');
const path = require('path');

async function createApiKey() {
  console.log('\n═══════════════════════════════════════════════════════════════════════');
  console.log('  CREATE POLYMARKET API CREDENTIALS');
  console.log('═══════════════════════════════════════════════════════════════════════\n');

  try {
    // 1. Get private key
    const privateKey = getSecret('privateKey');
    if (!privateKey || privateKey.trim() === '') {
      throw new Error('PRIVATE_KEY not found in secrets. Please set PRIVATE_KEY in .env or config/secrets.env');
    }

    const cleanKey = privateKey.trim();
    if (!cleanKey.startsWith('0x') || cleanKey.length !== 66) {
      throw new Error(`Invalid PRIVATE_KEY format. Expected: 0x followed by 64 hex characters. Got: ${cleanKey.substring(0, 10)}...`);
    }

    console.log('1. Loading private key...');
    console.log(`   Wallet: ${new Wallet(cleanKey).address}\n`);

    // 2. Create wallet signer
    const wallet = new Wallet(cleanKey);
    const signer = {
      getAddress: async () => wallet.address,
      signMessage: async (message) => {
        if (typeof message === 'string') {
          return await wallet.signMessage(message);
        }
        return await wallet.signMessage(message);
      },
      _signTypedData: async (domain, types, value) => {
        return await wallet.signTypedData(domain, types, value);
      },
      signTypedData: async (domain, types, value) => {
        return await wallet.signTypedData(domain, types, value);
      },
      _wallet: wallet
    };

    // 3. Initialize CLOB client
    console.log('2. Initializing CLOB client...');
    const client = new ClobClient(
      'https://clob.polymarket.com',
      137, // Polygon chain ID
      signer
    );
    console.log('   ✅ CLOB client initialized\n');

    // 4. Create or derive API credentials
    console.log('3. Creating/deriving API credentials...');
    let apiCreds;
    
    try {
      // Try to derive first (if API key already exists)
      apiCreds = await client.deriveApiKey();
      
      if (apiCreds && apiCreds.error) {
        console.log('   ⚠️  deriveApiKey returned error, creating new API key...');
        apiCreds = await client.createApiKey();
      } else {
        console.log('   ✅ API credentials derived from existing key\n');
      }
    } catch (error) {
      console.log('   ⚠️  Could not derive, creating new API key...');
      apiCreds = await client.createApiKey();
    }

    if (apiCreds && apiCreds.error) {
      throw new Error(`Failed to create API credentials: ${JSON.stringify(apiCreds.error)}`);
    }

    // 5. Extract credentials
    const apiKey = apiCreds?.key || apiCreds?.apiKey || apiCreds?.api_key;
    const secret = apiCreds?.secret || apiCreds?.apiSecret || apiCreds?.api_secret;
    const passphrase = apiCreds?.passphrase || apiCreds?.passPhrase || apiCreds?.pass_phrase;

    if (!apiKey || !secret || !passphrase) {
      console.error('   ❌ API credentials response:', JSON.stringify(apiCreds, null, 2));
      throw new Error('API credentials missing required fields (key, secret, passphrase)');
    }

    console.log('4. API Credentials Generated:');
    console.log('   ───────────────────────────────────────────────────────────────');
    console.log(`   API Key:     ${apiKey}`);
    console.log(`   Secret:      ${secret.substring(0, 20)}...`);
    console.log(`   Passphrase:  ${passphrase.substring(0, 20)}...`);
    console.log('   ───────────────────────────────────────────────────────────────\n');

    // 6. Save to .env file
    console.log('5. Saving credentials to .env file...');
    const envPath = path.join(process.cwd(), '.env');
    let envContent = '';

    // Read existing .env if it exists
    if (fs.existsSync(envPath)) {
      envContent = fs.readFileSync(envPath, 'utf8');
    }

    // Remove existing CLOB credentials if present
    envContent = envContent
      .split('\n')
      .filter(line => {
        const trimmed = line.trim();
        return !trimmed.startsWith('CLOB_API_KEY=') &&
               !trimmed.startsWith('CLOB_SECRET=') &&
               !trimmed.startsWith('CLOB_PASS_PHRASE=') &&
               !trimmed.startsWith('CLOB_PASSPHRASE=');
      })
      .join('\n');

    // Add new credentials
    const newCreds = [
      '',
      '# Polymarket CLOB API Credentials (L2 Authentication)',
      `CLOB_API_KEY=${apiKey}`,
      `CLOB_SECRET=${secret}`,
      `CLOB_PASS_PHRASE=${passphrase}`
    ].join('\n');

    envContent += newCreds + '\n';
    fs.writeFileSync(envPath, envContent, 'utf8');
    console.log(`   ✅ Credentials saved to ${envPath}\n`);

    // 7. Also save to config/secrets.env as backup
    const secretsPath = path.join(process.cwd(), 'config', 'secrets.env');
    let secretsContent = '';
    
    if (fs.existsSync(secretsPath)) {
      secretsContent = fs.readFileSync(secretsPath, 'utf8');
    }

    secretsContent = secretsContent
      .split('\n')
      .filter(line => {
        const trimmed = line.trim();
        return !trimmed.startsWith('CLOB_API_KEY=') &&
               !trimmed.startsWith('CLOB_SECRET=') &&
               !trimmed.startsWith('CLOB_PASS_PHRASE=') &&
               !trimmed.startsWith('CLOB_PASSPHRASE=');
      })
      .join('\n');

    const newSecretsCreds = [
      '',
      '# Polymarket CLOB API Credentials (L2 Authentication)',
      `CLOB_API_KEY=${apiKey}`,
      `CLOB_SECRET=${secret}`,
      `CLOB_PASS_PHRASE=${passphrase}`
    ].join('\n');

    secretsContent += newSecretsCreds + '\n';
    fs.writeFileSync(secretsPath, secretsContent, 'utf8');
    console.log(`   ✅ Credentials also saved to ${secretsPath}\n`);

    console.log('═══════════════════════════════════════════════════════════════════════');
    console.log('  ✅ SUCCESS');
    console.log('═══════════════════════════════════════════════════════════════════════');
    console.log('\nYour API credentials have been generated and saved.');
    console.log('You can now use them for L2 authentication with Polymarket CLOB.\n');

  } catch (error) {
    console.error('\n═══════════════════════════════════════════════════════════════════════');
    console.error('  ❌ ERROR');
    console.error('═══════════════════════════════════════════════════════════════════════');
    console.error(`\n${error.message}\n`);
    if (error.stack) {
      console.error(error.stack);
    }
    process.exit(1);
  }
}

// Run the script
createApiKey();

