# 🔑 Update Your Private Key Here

## File Locations

You can update your private key in **either** of these files:

### Option 1: `.env` file (Recommended - Gitignored)
**File**: `/Users/anujkumarkodam/Downloads/PolyMarket 2/.env`

**Direct link**: [`.env`](.env)

**Current content**:
```env
PRIVATE_KEY=0x0000000000000000000000000000000000000000000000000000000000000000
```

**Replace with your actual key**:
```env
PRIVATE_KEY=0xYOUR_ACTUAL_PRIVATE_KEY_HERE
```

---

### Option 2: `config/secrets.env` (Alternative)
**File**: `/Users/anujkumarkodam/Downloads/PolyMarket 2/config/secrets.env`

**Direct link**: [`config/secrets.env`](config/secrets.env)

**Current content**:
```env
PRIVATE_KEY=0x0000000000000000000000000000000000000000000000000000000000000000
```

**Replace with your actual key**:
```env
PRIVATE_KEY=0xYOUR_ACTUAL_PRIVATE_KEY_HERE
```

---

## Quick Steps

1. **Open one of the files above** (`.env` is recommended)
2. **Find the line**: `PRIVATE_KEY=0x0000000000000000000000000000000000000000000000000000000000000000`
3. **Replace** `0x0000000000000000000000000000000000000000000000000000000000000000` with your actual Polygon private key
4. **Save the file**
5. **Run the test**: `npm run test:monitor`

## Private Key Format

Your private key should be:
- **Format**: `0x` + 64 hex characters
- **Length**: 66 characters total (0x + 64 chars)
- **Example**: `0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef`

## After Updating

Once you've updated the private key, run:

```bash
npm run test:monitor
```

This will test:
- ✅ Market discovery
- ✅ CLOB client initialization
- ✅ Orderbook retrieval
- ✅ Live odds extraction
- ✅ Full market data

## Security Note

- ✅ `.env` file is gitignored (safe)
- ✅ Never commit your private key
- ✅ Use a dedicated trading wallet
- ✅ Keep backups secure

