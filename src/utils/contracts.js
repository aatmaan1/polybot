/**
 * Contract addresses for Polymarket on Polygon
 * Workaround for @polymarket/order-utils v2.0.0 which doesn't export getContracts
 */

// Polymarket Exchange contract on Polygon (chain ID 137)
// Source: REDEMPTION_GUIDE.md
const POLYGON_EXCHANGE = '0x4bFb41d5B3570DeFd03C39a9A4D8dE6Bd8B8982E';

// CTF (Conditional Tokens Framework) contract
const POLYGON_CTF = '0x4D97DCd97eC945f40cF65F87097ACe5EA0476045';

// USDC.e on Polygon
const POLYGON_USDC_E = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174';

/**
 * Get contract addresses for a given chain ID
 * @param {number} chainId - Chain ID (137 for Polygon)
 * @returns {object} Contract addresses
 */
function getContracts(chainId) {
  if (chainId === 137) {
    // Polygon mainnet
    return {
      Exchange: POLYGON_EXCHANGE,
      CTF: POLYGON_CTF,
      USDC: POLYGON_USDC_E
    };
  }
  
  throw new Error(`Unsupported chain ID: ${chainId}`);
}

module.exports = {
  getContracts,
  POLYGON_EXCHANGE,
  POLYGON_CTF,
  POLYGON_USDC_E
};

