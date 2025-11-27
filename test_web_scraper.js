/**
 * Test Web Scraper for Polymarket
 */

const { 
  scrapeLiveBTCMarkets, 
  scrapeMarketPage, 
  findBTC15mMarketsByPattern,
  getMarketBySlug
} = require('./src/polymarket/web_scraper');

async function testWebScraper() {
  console.log('=== Polymarket Web Scraper Test ===\n');

  try {
    // Test 1: Scrape specific market from URL
    console.log('1. Testing specific market scrape...');
    console.log('   Market: btc-updown-15m-1764256500');
    const marketData = await scrapeMarketPage('btc-updown-15m-1764256500');
      if (marketData) {
      console.log('   ✓ Market found!');
      console.log('     ID:', marketData.condition_id || marketData.id);
      console.log('     Question:', marketData.question || marketData.title);
      console.log('     End Date:', marketData.end_date_iso || marketData.endDate);
      } else {
      console.log('   ✗ Market not found (might need different approach)');
    }

    // Test 2: Find BTC-15m markets by pattern
    console.log('\n2. Testing BTC-15m pattern discovery...');
    const patternMarkets = await findBTC15mMarketsByPattern();
    console.log(`   ✓ Found ${patternMarkets.length} markets by pattern`);
    patternMarkets.forEach((m, i) => {
      console.log(`   ${i + 1}. ${m.question || m.title || m.slug}`);
      console.log(`      ID: ${m.condition_id || m.id}`);
      console.log(`      End: ${m.end_date_iso || m.endDate}`);
    });

    // Test 3: Scrape live BTC markets
    console.log('\n3. Testing live BTC market scraping...');
    const liveMarkets = await scrapeLiveBTCMarkets();
    console.log(`   ✓ Found ${liveMarkets.length} live BTC markets`);
    
    if (liveMarkets.length > 0) {
      console.log('\n   Live Markets:');
      liveMarkets.slice(0, 5).forEach((m, i) => {
        console.log(`   ${i + 1}. ${m.question || m.title || 'N/A'}`);
        console.log(`      Slug: ${m.slug || 'N/A'}`);
        console.log(`      ID: ${m.condition_id || m.id}`);
        console.log(`      End: ${m.end_date_iso || m.endDate}`);
        console.log(`      Source: ${m.source || 'unknown'}`);
        console.log('');
      });
    }

    // Summary
    console.log('\n=== Test Summary ===');
    console.log(`   Specific market test: ${marketData ? 'PASS' : 'FAIL'}`);
    console.log(`   Pattern discovery: ${patternMarkets.length > 0 ? 'PASS' : 'FAIL'}`);
    console.log(`   Live market scraping: ${liveMarkets.length > 0 ? 'PASS' : 'FAIL'}`);
    
    if (marketData || liveMarkets.length > 0) {
      console.log('\n   ✅ Web scraper is working!');
    } else {
      console.log('\n   ⚠️  Web scraper needs adjustment - website structure may have changed');
    }

  } catch (error) {
    console.error('\n✗ Test failed:', error.message);
    console.error(error.stack);
  }
}

if (require.main === module) {
  testWebScraper().then(() => {
    console.log('\nTest completed.');
    process.exit(0);
  }).catch(error => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { testWebScraper };
