#!/usr/bin/env node
/**
 * CTF Redemption Module - Correct Implementation
 * 
 * This module properly implements the Polymarket CTF redemption flow:
 * 1. Get conditionId from market/CLOB
 * 2. Compute positionId using getPositionId(collateral, parentCollectionId, conditionId, indexSet)
 * 3. Check balance using CTF.balanceOf(wallet, positionId)
 * 4. Check settlement using payoutDenominator(conditionId)
 * 5. Redeem using redeemPositions(collateral, parentCollectionId, conditionId, [indexSets])
 */

require("dotenv").config();
require("dotenv").config({ path: './config/secrets.env' });

const { ethers } = require("ethers");
const { getSecret } = require('../src/utils/config');

// ============================================================================
// CONSTANTS
// ============================================================================

const POLYGON_RPC = "https://polygon-rpc.com";

// Polymarket CTF Contract on Polygon
const CTF_CONTRACT = "0x4D97DCd97eC945f40cF65F87097ACe5EA0476045";

// Collateral token (USDC.e on Polygon - what Polymarket uses)
const USDC_E = "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174";

// Parent collection ID (zero for direct positions)
const ZERO_PARENT_COLLECTION = "0x0000000000000000000000000000000000000000000000000000000000000000";

// ============================================================================
// CTF ABI - Complete interface needed for redemption
// ============================================================================

const CTF_ABI = [
  // Balance checking
  "function balanceOf(address account, uint256 id) view returns (uint256)",
  "function balanceOfBatch(address[] accounts, uint256[] ids) view returns (uint256[])",
  
  // Settlement checking
  "function payoutDenominator(bytes32 conditionId) view returns (uint256)",
  "function payoutNumerators(bytes32 conditionId, uint256 index) view returns (uint256)",
  
  // Position ID calculation
  "function getCollectionId(bytes32 parentCollectionId, bytes32 conditionId, uint256 indexSet) view returns (bytes32)",
  "function getPositionId(address collateralToken, bytes32 collectionId) view returns (uint256)",
  
  // Condition info
  "function getOutcomeSlotCount(bytes32 conditionId) view returns (uint256)",
  
  // Redemption
  "function redeemPositions(address collateralToken, bytes32 parentCollectionId, bytes32 conditionId, uint256[] indexSets)",
  
  // Events
  "event PayoutRedemption(address indexed redeemer, address indexed collateralToken, bytes32 indexed parentCollectionId, bytes32 conditionId, uint256[] indexSets, uint256 payout)"
];

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Compute collection ID (matches CTF contract logic)
 * collectionId = keccak256(abi.encodePacked(parentCollectionId, conditionId, indexSet))
 */
function computeCollectionId(parentCollectionId, conditionId, indexSet) {
  // The CTF computes collection ID as:
  // keccak256(abi.encodePacked(parentCollectionId, conditionId)) XOR indexSet
  // But for simplicity, we'll use the contract's getCollectionId function
  
  // Manual computation for reference:
  const packed = ethers.solidityPacked(
    ['bytes32', 'bytes32'],
    [parentCollectionId, conditionId]
  );
  const hash = ethers.keccak256(packed);
  
  // XOR with indexSet (for outcome positions)
  const hashBigInt = BigInt(hash);
  const indexSetBigInt = BigInt(indexSet);
  const collectionIdBigInt = hashBigInt ^ indexSetBigInt;
  
  return '0x' + collectionIdBigInt.toString(16).padStart(64, '0');
}

/**
 * Compute position ID (matches CTF contract logic)
 * positionId = uint256(keccak256(abi.encodePacked(collateralToken, collectionId)))
 */
function computePositionId(collateralToken, collectionId) {
  const packed = ethers.solidityPacked(
    ['address', 'bytes32'],
    [collateralToken, collectionId]
  );
  const hash = ethers.keccak256(packed);
  return BigInt(hash);
}

/**
 * Get position ID for a specific outcome
 * @param collateralToken - USDC address
 * @param parentCollectionId - Usually 0x0...0 for direct positions
 * @param conditionId - The market's condition ID (bytes32)
 * @param indexSet - 1 for YES/UP, 2 for NO/DOWN (for binary markets)
 */
function getPositionIdLocal(collateralToken, parentCollectionId, conditionId, indexSet) {
  const collectionId = computeCollectionId(parentCollectionId, conditionId, indexSet);
  return computePositionId(collateralToken, collectionId);
}

// ============================================================================
// MAIN REDEMPTION CLASS
// ============================================================================

class CTFRedemption {
  constructor(privateKey, rpcUrl = POLYGON_RPC) {
    this.provider = new ethers.JsonRpcProvider(rpcUrl);
    this.wallet = new ethers.Wallet(privateKey, this.provider);
    this.ctf = new ethers.Contract(CTF_CONTRACT, CTF_ABI, this.wallet);
    this.collateralToken = USDC_E;
  }

  /**
   * Get position ID using contract's function (more reliable)
   */
  async getPositionIdFromContract(conditionId, indexSet) {
    try {
      const collectionId = await this.ctf.getCollectionId(
        ZERO_PARENT_COLLECTION,
        conditionId,
        indexSet
      );
      const positionId = await this.ctf.getPositionId(this.collateralToken, collectionId);
      return positionId;
    } catch (error) {
      // Fallback to local computation
      console.log("  ⚠️  Contract getPositionId failed, using local computation");
      return getPositionIdLocal(this.collateralToken, ZERO_PARENT_COLLECTION, conditionId, indexSet);
    }
  }

  /**
   * Check if condition is settled
   */
  async checkSettlement(conditionId) {
    try {
      const denominator = await this.ctf.payoutDenominator(conditionId);
      const isSettled = denominator > 0n;
      
      let payouts = { yes: 0n, no: 0n };
      if (isSettled) {
        payouts.yes = await this.ctf.payoutNumerators(conditionId, 0); // Index 0 = YES/UP
        payouts.no = await this.ctf.payoutNumerators(conditionId, 1);  // Index 1 = NO/DOWN
      }
      
      return {
        settled: isSettled,
        denominator,
        payouts,
        winningOutcome: payouts.yes > 0n ? 'YES/UP' : (payouts.no > 0n ? 'NO/DOWN' : 'NONE')
      };
    } catch (error) {
      return { settled: false, error: error.message };
    }
  }

  /**
   * Check balance for a specific outcome position
   */
  async checkBalance(conditionId, indexSet) {
    const positionId = await this.getPositionIdFromContract(conditionId, indexSet);
    const balance = await this.ctf.balanceOf(this.wallet.address, positionId);
    return { positionId, balance };
  }

  /**
   * Check all balances for a binary market
   */
  async checkAllBalances(conditionId) {
    const results = {
      yes: await this.checkBalance(conditionId, 1), // indexSet 1 = YES/UP
      no: await this.checkBalance(conditionId, 2)   // indexSet 2 = NO/DOWN
    };
    
    return results;
  }

  /**
   * Redeem positions for a resolved market
   * @param conditionId - The condition ID
   * @param indexSets - Array of index sets to redeem (e.g., [1] for YES, [2] for NO, [1,2] for both)
   */
  async redeemPositions(conditionId, indexSets = [1, 2]) {
    console.log("\n💰 Attempting redemption...");
    console.log("  Condition ID:", conditionId);
    console.log("  Index Sets:", indexSets);
    console.log("  Collateral:", this.collateralToken);
    console.log("  Parent Collection:", ZERO_PARENT_COLLECTION);
    
    try {
      // Estimate gas first
      const gasEstimate = await this.ctf.redeemPositions.estimateGas(
        this.collateralToken,
        ZERO_PARENT_COLLECTION,
        conditionId,
        indexSets
      );
      
      console.log("  Gas estimate:", gasEstimate.toString());
      
      // Send transaction
      const tx = await this.ctf.redeemPositions(
        this.collateralToken,
        ZERO_PARENT_COLLECTION,
        conditionId,
        indexSets,
        { gasLimit: gasEstimate * 120n / 100n } // 20% buffer
      );
      
      console.log("  Transaction sent:", tx.hash);
      console.log("  Waiting for confirmation...");
      
      const receipt = await tx.wait();
      
      if (receipt.status === 1) {
        console.log("\n  ✅ Redemption successful!");
        console.log("  Block:", receipt.blockNumber);
        console.log("  Gas used:", receipt.gasUsed.toString());
        
        // Parse redemption event
        const redemptionEvents = receipt.logs.filter(log => {
          try {
            const parsed = this.ctf.interface.parseLog(log);
            return parsed?.name === 'PayoutRedemption';
          } catch { return false; }
        });
        
        if (redemptionEvents.length > 0) {
          const event = this.ctf.interface.parseLog(redemptionEvents[0]);
          console.log("  Payout amount:", ethers.formatUnits(event.args.payout, 6), "USDC.e");
        }
        
        // Check for USDC.e transfers
        const transferSig = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
        let totalReceived = 0n;
        
        for (const log of receipt.logs) {
          if (log.address.toLowerCase() === this.collateralToken.toLowerCase() && log.topics[0] === transferSig) {
            const to = '0x' + log.topics[2].slice(26);
            if (to.toLowerCase() === this.wallet.address.toLowerCase()) {
              totalReceived += BigInt(log.data);
            }
          }
        }
        
        if (totalReceived > 0n) {
          console.log("\n🎉 USDC.e Received:", ethers.formatUnits(totalReceived, 6));
        }
        
        return { success: true, receipt, totalReceived };
      } else {
        console.log("\n  ❌ Transaction failed (status: 0)");
        return { success: false, receipt };
      }
      
    } catch (error) {
      console.error("\n  ❌ Redemption error:", error.message);
      if (error.reason) console.error("  Reason:", error.reason);
      return { success: false, error: error.message };
    }
  }

  /**
   * Full redemption flow for a market
   */
  async redeemMarket(conditionId) {
    console.log("\n═══════════════════════════════════════════════════════════════════════");
    console.log("  CTF REDEMPTION - CORRECT IMPLEMENTATION");
    console.log("═══════════════════════════════════════════════════════════════════════\n");
    
    console.log("📋 Configuration:");
    console.log("  Wallet:", this.wallet.address);
    console.log("  CTF Contract:", CTF_CONTRACT);
    console.log("  Collateral (USDC.e):", this.collateralToken);
    console.log("  Condition ID:", conditionId);
    console.log("");
    
    // Step 1: Check settlement
    console.log("Step 1: Checking settlement status...");
    const settlement = await this.checkSettlement(conditionId);
    
    if (!settlement.settled) {
      console.log("  ❌ Condition NOT SETTLED");
      console.log("  Cannot redeem until market is settled.");
      return { success: false, reason: "Not settled" };
    }
    
    console.log("  ✅ Condition IS SETTLED");
    console.log("  Payout denominator:", settlement.denominator.toString());
    console.log("  YES/UP payout:", settlement.payouts.yes.toString());
    console.log("  NO/DOWN payout:", settlement.payouts.no.toString());
    console.log("  Winning outcome:", settlement.winningOutcome);
    console.log("");
    
    // Step 2: Compute position IDs and check balances
    console.log("Step 2: Computing position IDs and checking balances...");
    
    const yesPositionId = await this.getPositionIdFromContract(conditionId, 1);
    const noPositionId = await this.getPositionIdFromContract(conditionId, 2);
    
    console.log("  YES/UP position ID:", yesPositionId.toString());
    console.log("  NO/DOWN position ID:", noPositionId.toString());
    
    const yesBalance = await this.ctf.balanceOf(this.wallet.address, yesPositionId);
    const noBalance = await this.ctf.balanceOf(this.wallet.address, noPositionId);
    
    console.log("  YES/UP balance:", ethers.formatUnits(yesBalance, 6), "tokens");
    console.log("  NO/DOWN balance:", ethers.formatUnits(noBalance, 6), "tokens");
    console.log("");
    
    // Determine which positions to redeem
    const indexSetsToRedeem = [];
    if (yesBalance > 0n) indexSetsToRedeem.push(1);
    if (noBalance > 0n) indexSetsToRedeem.push(2);
    
    if (indexSetsToRedeem.length === 0) {
      console.log("  ⚠️  No tokens found in wallet for this condition.");
      console.log("  Possible reasons:");
      console.log("  - Tokens already redeemed");
      console.log("  - Tokens held in exchange contract (not wallet)");
      console.log("  - Wrong condition ID");
      return { success: false, reason: "No balance" };
    }
    
    // Step 3: Calculate expected payout
    console.log("Step 3: Calculating expected payout...");
    let expectedPayout = 0n;
    
    if (yesBalance > 0n && settlement.payouts.yes > 0n) {
      const yesPayout = (yesBalance * settlement.payouts.yes) / settlement.denominator;
      expectedPayout += yesPayout;
      console.log("  YES/UP payout:", ethers.formatUnits(yesPayout, 6), "USDC.e");
    }
    
    if (noBalance > 0n && settlement.payouts.no > 0n) {
      const noPayout = (noBalance * settlement.payouts.no) / settlement.denominator;
      expectedPayout += noPayout;
      console.log("  NO/DOWN payout:", ethers.formatUnits(noPayout, 6), "USDC.e");
    }
    
    console.log("  Total expected:", ethers.formatUnits(expectedPayout, 6), "USDC.e");
    console.log("");
    
    if (expectedPayout === 0n) {
      console.log("  ⚠️  No winning tokens to redeem.");
      return { success: false, reason: "No winning position" };
    }
    
    // Step 4: Redeem
    console.log("Step 4: Redeeming positions...");
    const result = await this.redeemPositions(conditionId, indexSetsToRedeem);
    
    if (result.success) {
      console.log("\n═══════════════════════════════════════════════════════════════════════");
      console.log("  ✅✅✅ REDEMPTION COMPLETE! ✅✅✅");
      console.log("═══════════════════════════════════════════════════════════════════════\n");
      console.log("View on PolygonScan:");
      console.log("  https://polygonscan.com/tx/" + result.receipt.hash);
    }
    
    return result;
  }
}

// ============================================================================
// MARKET DISCOVERY HELPER
// ============================================================================

/**
 * Get conditionId from Gamma API using market slug
 * This is the CORRECT way to get the conditionId
 */
async function getConditionIdFromSlug(slug) {
  const axios = require('axios');
  try {
    const response = await axios.get(`https://gamma-api.polymarket.com/markets?slug=${slug}`);
    if (response.data && response.data.length > 0) {
      const market = response.data[0];
      return {
        conditionId: market.conditionId,
        question: market.question,
        endDate: market.endDate,
        winner: market.winner,
        tokens: market.tokens
      };
    }
    return null;
  } catch (error) {
    console.error("Error fetching market from Gamma:", error.message);
    return null;
  }
}

/**
 * Get conditionId from token ID by querying Gamma API
 * Useful when you have a CLOB token ID but need the condition
 */
async function findMarketByTokenId(tokenId) {
  const axios = require('axios');
  try {
    // Search recent BTC markets
    const response = await axios.get('https://gamma-api.polymarket.com/markets?limit=100&active=false&tag=crypto');
    if (response.data) {
      for (const market of response.data) {
        if (market.tokens) {
          for (const token of market.tokens) {
            if (token.token_id === tokenId) {
              return {
                conditionId: market.conditionId,
                question: market.question,
                slug: market.slug,
                outcome: token.outcome
              };
            }
          }
        }
      }
    }
    return null;
  } catch (error) {
    console.error("Error searching markets:", error.message);
    return null;
  }
}

// ============================================================================
// MAIN EXECUTION
// ============================================================================

async function main() {
  const privateKey = getSecret('privateKey');
  if (!privateKey) {
    throw new Error("Missing PRIVATE_KEY in secrets.env");
  }
  
  const redemption = new CTFRedemption(privateKey);
  
  // You can provide either:
  // 1. Direct conditionId
  // 2. Market slug (will fetch conditionId from Gamma API)
  
  // Example 1: Using market slug
  const MARKET_SLUG = process.argv[2] || "btc-updown-15m-1764577800";
  
  console.log("Looking up market:", MARKET_SLUG);
  const marketData = await getConditionIdFromSlug(MARKET_SLUG);
  
  if (!marketData) {
    console.error("❌ Could not find market with slug:", MARKET_SLUG);
    console.log("\nUsage: node scripts/ctf_redemption.js <market-slug>");
    console.log("Example: node scripts/ctf_redemption.js btc-updown-15m-1764577800");
    process.exit(1);
  }
  
  console.log("Found market:", marketData.question);
  console.log("Condition ID:", marketData.conditionId);
  console.log("");
  
  await redemption.redeemMarket(marketData.conditionId);
}

// Export additional helpers
module.exports.getConditionIdFromSlug = getConditionIdFromSlug;
module.exports.findMarketByTokenId = findMarketByTokenId;

// Export for use as module
module.exports = { CTFRedemption, getPositionIdLocal, computeCollectionId, computePositionId };

// Run if executed directly
if (require.main === module) {
  main().catch((error) => {
    console.error("\n❌ Fatal error:", error.message);
    if (error.stack) console.error(error.stack);
    process.exit(1);
  });
}

