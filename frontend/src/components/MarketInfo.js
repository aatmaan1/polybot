import React from 'react';
import './MarketInfo.css';

function MarketInfo({ market, currentPrice, timeframe, isLoading, isRunning, dataStaleAt }) {
  if (isLoading) {
    return (
      <div className="market-info">
        <h2>📊 Market Info</h2>
        <div className="market-empty">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center' }}>
            <div className="loading-spinner-small"></div>
            <p>Loading market data...</p>
          </div>
        </div>
      </div>
    );
  }
  
  if (!market) {
    return (
      <div className="market-info">
        <h2>📊 Market Info</h2>
        <div className="market-empty">
          <p>Start the bot to see market data</p>
          <p style={{ fontSize: '11px', color: '#999', marginTop: '8px' }}>
            Current market, odds, and price information will appear here
          </p>
        </div>
      </div>
    );
  }

  const pmUp = market.oddsUp ?? market.pmUp ?? 0.5;
  const pmDown = 1 - pmUp;
  const upPercent = (pmUp * 100).toFixed(1);
  const downPercent = (pmDown * 100).toFixed(1);

  // Only use scraped opening price - NO FALLBACK MECHANISMS
  // If scraping hasn't succeeded yet, show "N/A"
  const strikePrice = market.openingPrice?.openPrice || null;
  const priceDiff = currentPrice && strikePrice ? currentPrice - strikePrice : null;
  const priceDiffStr = priceDiff !== null 
    ? `${priceDiff >= 0 ? '+' : '-'}$${Math.abs(priceDiff).toFixed(2)}`
    : 'N/A';
  const currentWinning = priceDiff !== null ? (priceDiff >= 0 ? 'UP' : 'DOWN') : '?';

  // Calculate time remaining
  let timeRemaining = null;
  if (market.endDate) {
    const endTime = new Date(market.endDate).getTime();
    const remaining = endTime - Date.now();
    if (remaining > 0) {
      const mins = Math.floor(remaining / 60000);
      const secs = Math.floor((remaining % 60000) / 1000);
      timeRemaining = `${mins}m ${secs}s`;
    } else {
      timeRemaining = 'EXPIRED';
    }
  }

  // Check if data is stale (bot stopped)
  const isStale = !isRunning && dataStaleAt;
  const staleAge = isStale ? Math.floor((Date.now() - dataStaleAt) / 1000) : 0;

  return (
    <div className={`market-info ${isStale ? 'data-stale' : ''}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <h2>📊 Market Info</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {isRunning ? (
            <span className="status-dot live" title="Bot is running - Data is live">
              <span className="dot"></span> Live
            </span>
          ) : isStale ? (
            <span className="status-dot stopped" title={`Bot is stopped - Data is ${staleAge}s old`}>
              <span className="dot"></span> Stopped
            </span>
          ) : null}
        </div>
      </div>
      
      <div className="market-name">
        {market.question || market.slug || 'N/A'}
      </div>

      {market.slug && (
        <a
          href={`https://polymarket.com/event/${market.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="market-link"
        >
          🔗 View on Polymarket
        </a>
      )}

      <div className="market-details">
        <div className="detail-item">
          <span className="detail-label">Timeframe:</span>
          <span className="detail-value">{timeframe || 'N/A'}</span>
        </div>
        {timeRemaining && (
          <div className="detail-item">
            <span className="detail-label">Time Remaining:</span>
            <span className={`detail-value ${timeRemaining === 'EXPIRED' ? 'expired' : ''}`}>
              {timeRemaining}
            </span>
          </div>
        )}
      </div>

      <div className="price-section">
        <div className="price-item">
          <div className="price-label">BTC Price</div>
          <div className="price-value">
            ${currentPrice?.toLocaleString() || 'N/A'}
            {priceDiffStr !== 'N/A' && (
              <span className={`price-diff ${priceDiff >= 0 ? 'positive' : 'negative'}`}>
                {priceDiffStr}
              </span>
            )}
          </div>
          {currentWinning !== '?' && (
            <div className="price-indicator">
              Currently: <span className={currentWinning === 'UP' ? 'up' : 'down'}>{currentWinning}</span>
            </div>
          )}
        </div>

        <div className="price-item">
          <div className="price-label">Opening Price</div>
          <div className="price-value">${strikePrice?.toLocaleString() || 'N/A'}</div>
          {market.openingPrice?.source && (
            <div className="price-source">{market.openingPrice.source}</div>
          )}
        </div>
      </div>

      <div className="odds-section">
        <h3>Market Odds</h3>
        <div className="odds-display">
          <div className="odds-item up">
            <div className="odds-label">UP</div>
            <div className="odds-value">{upPercent}%</div>
            {market.bestBidAskUp && (
              <div className="odds-bidask">
                Bid: {(market.bestBidAskUp.bid * 100).toFixed(2)}% | 
                Ask: {(market.bestBidAskUp.ask * 100).toFixed(2)}%
              </div>
            )}
          </div>
          <div className="odds-item down">
            <div className="odds-label">DOWN</div>
            <div className="odds-value">{downPercent}%</div>
            {market.bestBidAskDown && (
              <div className="odds-bidask">
                Bid: {(market.bestBidAskDown.bid * 100).toFixed(2)}% | 
                Ask: {(market.bestBidAskDown.ask * 100).toFixed(2)}%
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default MarketInfo;

