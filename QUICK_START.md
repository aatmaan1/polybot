# Quick Start Guide

## Do You Need a Private Key?

### ✅ Test Market Discovery (NO Private Key Needed)
```bash
npm run test:discovery
```
This will:
- Find all BTC markets
- Show market info, strike prices, timing
- Extract token IDs
- **Works without private key!**

### ⚠️ Full Functionality (Private Key Required)
```bash
npm run test:monitor
```
This requires private key for:
- Orderbook data
- Live odds
- Best bid/ask prices

## Where to Set Your Private Key

### Option 1: Create `.env` file (Recommended)

**Location**: Project root (`/Users/anujkumarkodam/Downloads/PolyMarket 2/.env`)

```bash
# Create the file
touch .env

# Add your private key
echo "PRIVATE_KEY=your_polygon_private_key_here" >> .env
```

Or edit manually:
```env
PRIVATE_KEY=0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef
```

### Option 2: Use `config/secrets.env`

Edit `config/secrets.env`:
```env
PRIVATE_KEY=your_polygon_private_key_here
```

## Testing Steps

### Step 1: Test WITHOUT Private Key (Optional)
```bash
npm run test:discovery
```
✅ This works immediately - no setup needed!

### Step 2: Set Private Key (For Full Features)
1. Create `.env` file in project root
2. Add: `PRIVATE_KEY=your_key_here`
3. Run: `npm run test:monitor`

## What Private Key Do You Need?

- **Type**: Polygon (chainId: 137) wallet private key
- **Format**: `0x` + 64 hex characters
- **Example**: `0x1234...abcdef` (64 hex chars after 0x)

**Important**: 
- Keep it secret! Never commit to git
- Use a dedicated trading wallet
- The `.env` file is gitignored for security

## File Locations Summary

```
PolyMarket 2/
├── .env                          ← Create this (gitignored)
│   └── PRIVATE_KEY=...
│
├── config/
│   └── secrets.env               ← Alternative location
│       └── PRIVATE_KEY=...
│
└── src/utils/
    └── config.js                 ← Loads from .env or secrets.env
```

## Verification

Check if your key is loaded:
```bash
node -e "const {getSecret} = require('./src/utils/config'); console.log(getSecret('privateKey') ? '✅ Key loaded' : '❌ Key not found')"
```

## Next Steps

1. ✅ Try `npm run test:discovery` (no key needed)
2. ✅ Create `.env` with your `PRIVATE_KEY`
3. ✅ Run `npm run test:monitor` for full test
4. ✅ Run `npm run monitor` for live monitoring

See `PRIVATE_KEY_SETUP.md` for detailed information.

