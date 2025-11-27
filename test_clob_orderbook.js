/**
 * Test CLOB orderbook fetching
 */

const clob = require('./src/polymarket/clob');
const { findAllBTCMarkets, getMarketData } = require('./src/polymarket/market_monitor');

async function testOrderbook() {
  console.log('Testing CLOB orderbook fetching...\n');
  
  // Check if CLOB is initialized
  try {
    await clob.initialize();
    console.log('✅ CLOB initialized successfully\n');
  } catch (error) {
    console.error('❌ CLOB initialization failed:', error.message);
    return;
  }
  
  // Get a live market
  console.log('Finding live BTC markets...');
  const markets = await findAllBTCMarkets();
  const live15m = markets.filter(m => {
    const slug = (m.slug || '').toLowerCase();
    return slug.includes('btc-updown-15m-') && m.endDate && new Date(m.endDate).getTime() > Date.now();
  });
  
  if (live15m.length === 0) {
    console.log('No live 15m markets found');
    return;
  }
  
  const market = live15m[0];
  console.log(`\nTesting with market: ${market.question}`);
  console.log(`Condition ID: ${market.conditionId || market.condition_id}`);
  
  // Get market data
  const marketData = await getMarketData(market);
  
  console.log(`\nUP Token ID (CLOB): ${marketData.tokenIds.clobTokenIds?.[0]}`);
  console.log(`DOWN Token ID (CLOB): ${marketData.tokenIds.clobTokenIds?.[1]}`);
  
  // Try fetching orderbook directly
  console.log('\nTesting orderbook fetch...');
  
  if (marketData.tokenIds.clobTokenIds && marketData.tokenIds.clobTokenIds.length >= 2) {
    const upTokenId = marketData.tokenIds.clobTokenIds[0];
    const downTokenId = marketData.tokenIds.clobTokenIds[1];
    
    console.log(`\nFetching UP orderbook...`);
    const upOrderbook = await clob.getOrderbook(marketData.marketId, upTokenId);
    console.log('UP Orderbook:', upOrderbook ? 'Found' : 'Not found');
    if (upOrderbook) {
      console.log('  Bids:', upOrderbook.bids?.length || 0);
      console.log('  Asks:', upOrderbook.asks?.length || 0);
    }
    
    console.log(`\nFetching DOWN orderbook...`);
    const downOrderbook = await clob.getOrderbook(marketData.marketId, downTokenId);
    console.log('DOWN Orderbook:', downOrderbook ? 'Found' : 'Not found');
    if (downOrderbook) {
      console.log('  Bids:', downOrderbook.bids?.length || 0);
      console.log('  Asks:', downOrderbook.asks?.length || 0);
    }
  }
}

testOrderbook().catch(console.error);

