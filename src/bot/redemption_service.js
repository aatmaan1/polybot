/**
 * MODULE 4: Redemption Service
 * Automatically redeems tokens from resolved markets
 * 
 * Key Learning: The conditionId MUST match the specific market!
 * Get it from Gamma API using market slug, NOT from arbitrary sources.
 */

const { ethers } = require('ethers');
const axios = require('axios');
const { getSecret } = require('../utils/config');
const logger = require('./logger');
const positionTracker = require('./position_tracker');

// ============================================================================
// CONSTANTS
// ============================================================================

const POLYGON_RPC = "https://polygon-rpc.com";

// Polymarket CTF Contract on Polygon
const CTF_CONTRACT = "0x4D97DCd97eC945f40cF65F87097ACe5EA0476045";

// Collateral token (USDC.e on Polygon - what Polymarket uses)
const USDC_E = "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174";

// Parent collection ID (zero for direct positions)
const ZERO_PARENT = "0x0000000000000000000000000000000000000000000000000000000000000000";

// CTF ABI
const CTF_ABI = [
  "function balanceOf(address account, uint256 id) view returns (uint256)",
  "function payoutDenominator(bytes32 conditionId) view returns (uint256)",
  "function payoutNumerators(bytes32 conditionId, uint256 index) view returns (uint256)",
  "function getCollectionId(bytes32 parentCollectionId, bytes32 conditionId, uint256 indexSet) view returns (bytes32)",
  "function getPositionId(address collateralToken, bytes32 collectionId) view returns (uint256)",
  "function redeemPositions(address collateralToken, bytes32 parentCollectionId, bytes32 conditionId, uint256[] indexSets)"
];

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  magenta: '\x1b[35m'
};

// ============================================================================
// REDEMPTION SERVICE CLASS
// ============================================================================

class RedemptionService {
  constructor() {
    this.initialized = false;
    this.provider = null;
    this.wallet = null;
    this.ctf = null;
    
    // Track markets we've traded on
    // Format: { slug: { conditionId, endDate, positions: [{ direction, tokenId, size }] } }
    this.trackedMarkets = {};
    
    // Pending redemptions
    this.pendingRedemptions = [];
    
    // Completed redemptions
    this.completedRedemptions = [];
  }

  /**
   * Initialize the redemption service
   */
  async initialize() {
    if (this.initialized) return;

    try {
      const privateKey = getSecret('privateKey');
      if (!privateKey) {
        throw new Error('Missing PRIVATE_KEY for redemption service');
      }

      this.provider = new ethers.JsonRpcProvider(POLYGON_RPC);
      this.wallet = new ethers.Wallet(privateKey, this.provider);
      this.ctf = new ethers.Contract(CTF_CONTRACT, CTF_ABI, this.wallet);

      this.initialized = true;
      logger.info('Redemption service initialized', {
        wallet: this.wallet.address,
        ctfContract: CTF_CONTRACT
      });
    } catch (error) {
      logger.error('Failed to initialize redemption service', { error: error.message });
      throw error;
    }
  }

  /**
   * Track a market when we open a position
   * @param {object} market - Market data from trading
   * @param {object} position - Position we just opened
   */
  trackMarket(market, position) {
    const slug = market.slug;
    if (!slug) {
      logger.warn('Cannot track market without slug', { market });
      return;
    }

    const conditionId = market.conditionId || market.condition_id;
    const endDate = market.endDate || market.end_date_iso || market.end_date;

    if (!this.trackedMarkets[slug]) {
      this.trackedMarkets[slug] = {
        slug,
        conditionId,
        endDate: new Date(endDate),
        question: market.question || market.title,
        positions: []
      };
    }

    // Add position to tracked market
    this.trackedMarkets[slug].positions.push({
      direction: position.direction,
      tokenId: position.tokenId,
      size: position.positionSize,
      entryPrice: position.entryPrice,
      timestamp: position.timestamp,
      positionId: position.id
    });

    logger.info('Tracking market for redemption', {
      slug,
      conditionId,
      endDate,
      positionCount: this.trackedMarkets[slug].positions.length
    });
  }

  /**
   * Get conditionId from Gamma API using market slug
   * This is the CRITICAL step - must use correct conditionId!
   */
  async getConditionIdFromSlug(slug) {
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
      logger.error('Error fetching conditionId from Gamma', { slug, error: error.message });
      return null;
    }
  }

  /**
   * Check if a condition is settled
   */
  async checkSettlement(conditionId) {
    try {
      const denominator = await this.ctf.payoutDenominator(conditionId);
      const isSettled = denominator > 0n;

      let payouts = { up: 0n, down: 0n };
      let winningOutcome = null;

      if (isSettled) {
        payouts.up = await this.ctf.payoutNumerators(conditionId, 0);
        payouts.down = await this.ctf.payoutNumerators(conditionId, 1);
        winningOutcome = payouts.up > 0n ? 'UP' : (payouts.down > 0n ? 'DOWN' : null);
      }

      return {
        settled: isSettled,
        denominator,
        payouts,
        winningOutcome
      };
    } catch (error) {
      logger.error('Error checking settlement', { conditionId, error: error.message });
      return { settled: false, error: error.message };
    }
  }

  /**
   * Get position ID from contract
   */
  async getPositionId(conditionId, indexSet) {
    try {
      const collectionId = await this.ctf.getCollectionId(ZERO_PARENT, conditionId, indexSet);
      const positionId = await this.ctf.getPositionId(USDC_E, collectionId);
      return positionId;
    } catch (error) {
      logger.error('Error getting position ID', { conditionId, indexSet, error: error.message });
      return null;
    }
  }

  /**
   * Check token balance
   */
  async checkBalance(positionId) {
    try {
      const balance = await this.ctf.balanceOf(this.wallet.address, positionId);
      return balance;
    } catch (error) {
      logger.error('Error checking balance', { positionId: positionId.toString(), error: error.message });
      return 0n;
    }
  }

  /**
   * Redeem positions for a resolved market
   */
  async redeemPositions(conditionId, indexSets) {
    try {
      // Estimate gas
      const gasEstimate = await this.ctf.redeemPositions.estimateGas(
        USDC_E,
        ZERO_PARENT,
        conditionId,
        indexSets
      );

      // Send transaction
      const tx = await this.ctf.redeemPositions(
        USDC_E,
        ZERO_PARENT,
        conditionId,
        indexSets,
        { gasLimit: gasEstimate * 150n / 100n }
      );

      logger.info('Redemption transaction sent', { hash: tx.hash, conditionId });

      const receipt = await tx.wait();

      if (receipt.status === 1) {
        // Check for USDC.e transfers
        const transferSig = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
        let totalReceived = 0n;

        for (const log of receipt.logs) {
          if (log.address.toLowerCase() === USDC_E.toLowerCase() && log.topics[0] === transferSig) {
            const to = '0x' + log.topics[2].slice(26);
            if (to.toLowerCase() === this.wallet.address.toLowerCase()) {
              totalReceived += BigInt(log.data);
            }
          }
        }

        return {
          success: true,
          hash: receipt.hash,
          blockNumber: receipt.blockNumber,
          gasUsed: receipt.gasUsed,
          usdcReceived: totalReceived
        };
      } else {
        return { success: false, reason: 'Transaction failed' };
      }
    } catch (error) {
      logger.error('Redemption failed', { conditionId, error: error.message });
      return { success: false, error: error.message };
    }
  }

  /**
   * Check and redeem a single market
   */
  async checkAndRedeemMarket(slug) {
    if (!this.initialized) await this.initialize();

    console.log(`\n${colors.cyan}🔍 Checking market for redemption: ${slug}${colors.reset}`);

    // Get correct conditionId from Gamma API
    const marketData = await this.getConditionIdFromSlug(slug);
    if (!marketData) {
      console.log(`${colors.yellow}⚠️  Could not fetch market data for: ${slug}${colors.reset}`);
      return null;
    }

    const conditionId = marketData.conditionId;
    console.log(`  Condition ID: ${conditionId}`);
    console.log(`  Question: ${marketData.question}`);

    // Check settlement
    const settlement = await this.checkSettlement(conditionId);
    
    if (!settlement.settled) {
      console.log(`${colors.yellow}⏳ Market not yet settled${colors.reset}`);
      return { status: 'not_settled', slug, conditionId };
    }

    console.log(`${colors.green}✅ Market SETTLED - Winner: ${settlement.winningOutcome}${colors.reset}`);

    // Get position IDs
    const upPositionId = await this.getPositionId(conditionId, 1);
    const downPositionId = await this.getPositionId(conditionId, 2);

    // Check balances
    const upBalance = await this.checkBalance(upPositionId);
    const downBalance = await this.checkBalance(downPositionId);

    const upBalanceFormatted = parseFloat(ethers.formatUnits(upBalance, 6));
    const downBalanceFormatted = parseFloat(ethers.formatUnits(downBalance, 6));

    console.log(`  UP balance: ${upBalanceFormatted.toFixed(6)} tokens`);
    console.log(`  DOWN balance: ${downBalanceFormatted.toFixed(6)} tokens`);

    // Determine what to redeem
    const indexSetsToRedeem = [];
    let expectedPayout = 0n;

    if (upBalance > 0n && settlement.payouts.up > 0n) {
      indexSetsToRedeem.push(1);
      expectedPayout += (upBalance * settlement.payouts.up) / settlement.denominator;
    }
    if (downBalance > 0n && settlement.payouts.down > 0n) {
      indexSetsToRedeem.push(2);
      expectedPayout += (downBalance * settlement.payouts.down) / settlement.denominator;
    }

    if (indexSetsToRedeem.length === 0) {
      if (upBalance > 0n || downBalance > 0n) {
        console.log(`${colors.red}❌ You have tokens but they are LOSING positions${colors.reset}`);
        console.log(`   Winner: ${settlement.winningOutcome}`);
        return { status: 'losing_position', slug, conditionId, winningOutcome: settlement.winningOutcome };
      }
      console.log(`${colors.yellow}⚠️  No tokens to redeem${colors.reset}`);
      return { status: 'no_balance', slug, conditionId };
    }

    // Redeem!
    console.log(`\n${colors.green}💰 Redeeming ${indexSetsToRedeem.includes(1) ? 'UP' : ''}${indexSetsToRedeem.includes(2) ? 'DOWN' : ''} positions...${colors.reset}`);
    console.log(`  Expected payout: ${ethers.formatUnits(expectedPayout, 6)} USDC.e`);

    const result = await this.redeemPositions(conditionId, indexSetsToRedeem);

    if (result.success) {
      const received = parseFloat(ethers.formatUnits(result.usdcReceived, 6));
      
      console.log(`\n${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
      console.log(`${colors.bright}${colors.green}  ✅ REDEMPTION SUCCESSFUL!${colors.reset}`);
      console.log(`${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}`);
      console.log(`${colors.green}Market:${colors.reset} ${marketData.question}`);
      console.log(`${colors.green}USDC.e Received:${colors.reset} $${received.toFixed(2)}`);
      console.log(`${colors.green}Transaction:${colors.reset} ${result.hash}`);
      console.log(`${colors.cyan}🔗 View on PolygonScan:${colors.reset} https://polygonscan.com/tx/${result.hash}`);
      console.log(`${colors.bright}${colors.green}═══════════════════════════════════════════════════════════════════════${colors.reset}\n`);

      // Log the redemption
      logger.trade({
        action: 'REDEEM',
        slug,
        conditionId,
        usdcReceived: received,
        txHash: result.hash,
        winningOutcome: settlement.winningOutcome
      });

      // Add to completed redemptions
      this.completedRedemptions.push({
        slug,
        conditionId,
        usdcReceived: received,
        txHash: result.hash,
        timestamp: Date.now()
      });

      return { status: 'redeemed', ...result, usdcReceived: received };
    } else {
      console.log(`${colors.red}❌ Redemption failed: ${result.error || result.reason}${colors.reset}`);
      return { status: 'failed', slug, conditionId, error: result.error };
    }
  }

  /**
   * Check all tracked markets for redemption
   * Called periodically by the main trading loop
   */
  async checkAllTrackedMarkets() {
    if (!this.initialized) await this.initialize();

    const now = new Date();
    const results = [];

    for (const [slug, market] of Object.entries(this.trackedMarkets)) {
      // Check if market has ended
      if (market.endDate && new Date(market.endDate) > now) {
        // Market hasn't ended yet
        continue;
      }

      // Market has ended, check for redemption
      try {
        const result = await this.checkAndRedeemMarket(slug);
        results.push(result);

        // Remove from tracking if successfully redeemed or no balance
        if (result && (result.status === 'redeemed' || result.status === 'no_balance' || result.status === 'losing_position')) {
          delete this.trackedMarkets[slug];
        }
      } catch (error) {
        logger.error('Error checking market for redemption', { slug, error: error.message });
      }

      // Small delay between markets to avoid rate limiting
      await new Promise(resolve => setTimeout(resolve, 1000));
    }

    return results;
  }

  /**
   * Check a specific market by slug (can be called manually)
   */
  async checkMarket(slug) {
    return this.checkAndRedeemMarket(slug);
  }

  /**
   * Get all tracked markets
   */
  getTrackedMarkets() {
    return this.trackedMarkets;
  }

  /**
   * Get completed redemptions
   */
  getCompletedRedemptions() {
    return this.completedRedemptions;
  }

  /**
   * Manually add a market to track
   */
  addMarketToTrack(slug, conditionId, endDate, question = '') {
    this.trackedMarkets[slug] = {
      slug,
      conditionId,
      endDate: new Date(endDate),
      question,
      positions: []
    };
    logger.info('Manually added market to track', { slug, conditionId, endDate });
  }
}

// Export singleton instance
module.exports = new RedemptionService();




