# Private Key Setup Instructions

## Overview

To access live odds and orderbook data from Polymarket's CLOB (Central Limit Order Book), you need to provide your Polygon wallet private key.

## Where to Set Your Private Key

You have **two options** - use either one:

### Option 1: `.env` file (Recommended)
Create or edit `.env` file in the project root directory:

```bash
# Location: /Users/anujkumarkodam/Downloads/PolyMarket 2/.env

PRIVATE_KEY=0xYOUR_PRIVATE_KEY_HERE
```

### Option 2: `config/secrets.env` file
Edit the existing file:

```bash
# Location: /Users/anujkumarkodam/Downloads/PolyMarket 2/config/secrets.env

PRIVATE_KEY=0xYOUR_PRIVATE_KEY_HERE
```

## Format

- Must start with `0x`
- Followed by 64 hexadecimal characters
- Example: `0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef`

## How to Get Your Private Key

1. **From MetaMask:**
   - Open MetaMask extension
   - Click the three dots menu → Account details
   - Click "Export Private Key"
   - Enter your password
   - Copy the private key

2. **From Other Wallets:**
   - Check your wallet's export/backup settings
   - Look for "Private Key" or "Export Private Key" option

## Security Notes

⚠️ **IMPORTANT:**
- Never share your private key with anyone
- Never commit `.env` or `secrets.env` files to version control
- Keep your private key secure and backed up safely
- This key gives full access to your wallet funds

## Verification

After setting your private key, run the monitor. You should see:
- `[CLOB] Initialized` in the logs
- Real-time odds from orderbook (not fallback API odds)
- Best bid/ask prices displayed

If you see warnings like:
- `CLOB not initialized - PRIVATE_KEY missing or invalid`
- `Using API fallback odds` (instead of orderbook odds)

Then your private key is not being loaded correctly. Check:
1. File exists and has correct path
2. Format is correct (starts with `0x`, 64 hex chars)
3. No extra spaces or quotes around the key
4. File permissions allow reading

## Current Status

Your private key is currently set in:
- `config/secrets.env` ✅

To update it, edit that file and replace the `PRIVATE_KEY` value.
