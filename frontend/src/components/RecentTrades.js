import React from 'react';
import './RecentTrades.css';

function RecentTrades({ trades, isRunning, dataStaleAt, onExitPosition, onExitAll, tradingEnabled }) {
  const isStale = !isRunning && dataStaleAt;
  const staleAge = isStale ? Math.floor((Date.now() - dataStaleAt) / 1000) : 0;

  if (!trades || trades.length === 0) {
    return (
      <div className={`recent-trades ${isStale ? 'data-stale' : ''}`}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <h2>📋 Recent Trades</h2>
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
        <div className="trades-empty">
          <p>No recent trades</p>
        </div>
      </div>
    );
  }

  const formatTimeAgo = (timestamp) => {
    const seconds = Math.floor((Date.now() - timestamp) / 1000);
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    return `${hours}h ago`;
  };

  // Filter trades to show only BUY trades that are FILLED (open positions)
  const openPositions = trades.filter(trade => 
    trade.action === 'BUY' && 
    trade.status === 'FILLED' && 
    !trade.isExit
  );

  return (
    <div className={`recent-trades ${isStale ? 'data-stale' : ''}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <h2>📋 Recent Trades</h2>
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
      
      {/* Exit All Button - only show if there are open positions and trading is enabled */}
      {openPositions.length > 0 && tradingEnabled && isRunning && (
        <div style={{ marginBottom: '12px' }}>
          <button
            className="btn-exit-all"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (onExitAll && window.confirm(`Exit all ${openPositions.length} position(s)?`)) {
                onExitAll();
              }
            }}
            onMouseDown={(e) => e.stopPropagation()}
            type="button"
          >
            ⚠️ Exit All Positions ({openPositions.length})
          </button>
        </div>
      )}
      
      <div className="trades-list">
        {trades.slice(0, 10).map((trade, idx) => (
          <div key={idx} className={`trade-item ${trade.direction?.toLowerCase()}`}>
            <div className="trade-header">
              <span className={`trade-direction ${trade.direction?.toLowerCase()}`}>
                {trade.direction}
              </span>
              <span className="trade-time">{formatTimeAgo(trade.timestamp)}</span>
            </div>
            <div className="trade-details">
              <div className="trade-detail">
                <span className="detail-label">Size:</span>
                <span className="detail-value">{trade.size?.toFixed(2) || 'N/A'}</span>
              </div>
              <div className="trade-detail">
                <span className="detail-label">Price:</span>
                <span className="detail-value">${trade.price?.toFixed(4) || 'N/A'}</span>
              </div>
              {trade.usdValue && (
                <div className="trade-detail">
                  <span className="detail-label">Value:</span>
                  <span className="detail-value">${trade.usdValue.toFixed(2)}</span>
                </div>
              )}
              {trade.edge && (
                <div className="trade-detail">
                  <span className="detail-label">Edge:</span>
                  <span className="detail-value">{(trade.edge * 100).toFixed(1)}%</span>
                </div>
              )}
            </div>
            {trade.orderId && (
              <div className="trade-order">
                Order: <span className="order-id">{trade.orderId}</span>
              </div>
            )}
            {trade.status && (
              <div className={`trade-status ${trade.status.toLowerCase()}`}>
                {trade.status}
              </div>
            )}
            {/* Exit button - only show for BUY trades that are FILLED and not already exited */}
            {trade.action === 'BUY' && 
             trade.status === 'FILLED' && 
             !trade.isExit && 
             tradingEnabled && 
             isRunning && (
              <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid #e5e5e5' }}>
                <button
                  className="btn-exit-position"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (onExitPosition && window.confirm(`Exit ${trade.direction} position (${trade.size?.toFixed(2)} tokens)?`)) {
                      onExitPosition(trade.direction, trade.size);
                    }
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                  type="button"
                >
                  🚪 Exit Position
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default RecentTrades;

