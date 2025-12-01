import React from 'react';
import './RecentTrades.css';

function RecentTrades({ trades }) {
  if (!trades || trades.length === 0) {
    return (
      <div className="recent-trades">
        <h2>📋 Recent Trades</h2>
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

  return (
    <div className="recent-trades">
      <h2>📋 Recent Trades</h2>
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
          </div>
        ))}
      </div>
    </div>
  );
}

export default RecentTrades;

