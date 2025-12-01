import React from 'react';
import './Portfolio.css';

function Portfolio({ walletStatus, isRunning, dataStaleAt }) {
  const isStale = !isRunning && dataStaleAt;
  const staleAge = isStale ? Math.floor((Date.now() - dataStaleAt) / 1000) : 0;

  if (!walletStatus) {
    return (
      <div className="portfolio">
        <h2>💰 Portfolio</h2>
        <div className="portfolio-empty">
          <p>Start the bot to see portfolio data</p>
          <p style={{ fontSize: '11px', color: '#999', marginTop: '8px' }}>
            Wallet balance, P&L, and token positions will appear here
          </p>
        </div>
      </div>
    );
  }

  const pnlColor = walletStatus.pnl >= 0 ? 'positive' : 'negative';
  const pnlSign = walletStatus.pnl >= 0 ? '+' : '';
  const exposureColor = walletStatus.exposurePercent >= 25 ? 'high' : 
                        walletStatus.exposurePercent >= 20 ? 'medium' : 'low';

  return (
    <div className={`portfolio ${isStale ? 'data-stale' : ''}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <h2>💰 Portfolio</h2>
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
      
      <div className="portfolio-hero">
        <div className="hero-main">
          <div className="hero-label">Total Portfolio Value</div>
          <div className="hero-value">${walletStatus.totalPortfolioValue?.toFixed(2) || '0.00'}</div>
          <div className={`hero-pnl ${pnlColor}`}>
            {pnlSign}${walletStatus.pnl?.toFixed(2) || '0.00'} ({pnlSign}{walletStatus.pnlPercent?.toFixed(2) || '0.00'}%)
          </div>
        </div>
        <div className="hero-stats">
          <div className="stat-item">
            <div className="stat-label">USDC.e</div>
            <div className="stat-value">${walletStatus.usdc?.toFixed(2) || '0.00'}</div>
          </div>
          <div className="stat-item">
            <div className="stat-label">Exposure</div>
            <div className={`stat-value exposure ${exposureColor}`}>
              {walletStatus.exposurePercent?.toFixed(1) || '0'}%
            </div>
          </div>
        </div>
      </div>

      <div className="portfolio-grid">
        <div className="portfolio-card highlight">
          <div className="card-icon">💵</div>
          <div className="card-content">
            <div className="card-label">USDC.e Balance</div>
            <div className="card-value">${walletStatus.usdc?.toFixed(2) || '0.00'}</div>
          </div>
        </div>

        <div className="portfolio-card highlight">
          <div className="card-icon">📊</div>
          <div className="card-content">
            <div className="card-label">Total Value</div>
            <div className="card-value">${walletStatus.totalPortfolioValue?.toFixed(2) || '0.00'}</div>
          </div>
        </div>

        <div className={`portfolio-card pnl-card ${pnlColor}`}>
          <div className="card-icon">{walletStatus.pnl >= 0 ? '📈' : '📉'}</div>
          <div className="card-content">
            <div className="card-label">P&L</div>
            <div className={`card-value ${pnlColor}`}>
              {pnlSign}${walletStatus.pnl?.toFixed(2) || '0.00'}
            </div>
            <div className="pnl-percent">
              {pnlSign}{walletStatus.pnlPercent?.toFixed(2) || '0.00'}%
            </div>
          </div>
        </div>

        <div className={`portfolio-card exposure-card ${exposureColor}`}>
          <div className="card-icon">⚡</div>
          <div className="card-content">
            <div className="card-label">Exposure</div>
            <div className={`card-value exposure ${exposureColor}`}>
              {walletStatus.exposurePercent?.toFixed(1) || '0'}%
            </div>
            <div className="exposure-limit">
              / {walletStatus.maxExposurePercent || 25}% max
            </div>
          </div>
        </div>
      </div>

      <div className="token-positions">
        <h3>Token Positions</h3>
        <div className="token-grid">
          <div className="token-item up">
            <div className="token-label">UP Tokens</div>
            <div className="token-amount">{walletStatus.tokens?.UP?.toFixed(2) || '0.00'}</div>
            <div className="token-value">${walletStatus.tokenValues?.UP?.toFixed(2) || '0.00'}</div>
          </div>
          <div className="token-item down">
            <div className="token-label">DOWN Tokens</div>
            <div className="token-amount">{walletStatus.tokens?.DOWN?.toFixed(2) || '0.00'}</div>
            <div className="token-value">${walletStatus.tokenValues?.DOWN?.toFixed(2) || '0.00'}</div>
          </div>
        </div>
      </div>

      {walletStatus.startingPortfolioValue && (
        <div className="portfolio-starting">
          <div className="starting-label">Starting Portfolio Value</div>
          <div className="starting-value">${walletStatus.startingPortfolioValue.toFixed(2)}</div>
        </div>
      )}
    </div>
  );
}

export default Portfolio;

