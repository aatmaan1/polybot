import React from 'react';
import './TradingSignal.css';

function TradingSignal({ prediction, edge, signal, isLoading, hasMarket, isRunning, dataStaleAt }) {
  if (isLoading && hasMarket) {
    return (
      <div className="trading-signal">
        <h2>📈 Trading Signal</h2>
        <div className="signal-empty">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center' }}>
            <div className="loading-spinner-small"></div>
            <p>Calculating signals...</p>
          </div>
        </div>
      </div>
    );
  }
  
  if (!prediction || !edge) {
    return (
      <div className="trading-signal">
        <h2>📈 Trading Signal</h2>
        <div className="signal-empty">
          {hasMarket ? (
            <>
              <p>Waiting for signal data...</p>
              <p style={{ fontSize: '11px', color: '#999', marginTop: '8px' }}>
                Predictions will appear once the bot analyzes the market
              </p>
            </>
          ) : (
            <>
              <p>Start the bot to see trading signals</p>
              <p style={{ fontSize: '11px', color: '#999', marginTop: '8px' }}>
                Predictions, edge calculations, and trade recommendations will appear here
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  const pUp = prediction.pUp ?? 0.5;
  const modelUpPercent = (pUp * 100).toFixed(1);
  const pmUp = edge.pmUp ?? 0.5;
  const marketUpPercent = (pmUp * 100).toFixed(1);
  
  const edgeDiff = pUp - pmUp;
  const edgePercent = (edgeDiff * 100).toFixed(1);
  const edgeColor = Math.abs(edgeDiff) < 0.02 ? 'neutral' : edgeDiff > 0 ? 'positive' : 'negative';

  const action = edge.action || 'NO_TRADE';
  const actionColor = action === 'BUY_UP' ? 'up' : action === 'BUY_DOWN' ? 'down' : 'neutral';
  const actionIcon = action === 'BUY_UP' ? '🟢' : action === 'BUY_DOWN' ? '🔴' : '⏸';
  const actionText = action === 'BUY_UP' ? 'BUY UP' : action === 'BUY_DOWN' ? 'BUY DOWN' : 'NO TRADE';
  const stabilityText = edge.stable ? '(CONFIRMED)' : '(waiting...)';

  const edgeUp = edge.edgeUp ?? 0;
  const edgeDown = edge.edgeDown ?? 0;
  const edgeUpPercent = (edgeUp * 100).toFixed(1);
  const edgeDownPercent = (edgeDown * 100).toFixed(1);

  // Check if data is stale (bot stopped)
  const isStale = !isRunning && dataStaleAt;
  const staleAge = isStale ? Math.floor((Date.now() - dataStaleAt) / 1000) : 0;

  return (
    <div className={`trading-signal ${isStale ? 'data-stale' : ''}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <h2>📈 Trading Signal</h2>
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
      
      <div className="signal-action">
        <div className={`action-badge ${actionColor}`}>
          <span className="action-icon">{actionIcon}</span>
          <span className="action-text">{actionText}</span>
          <span className="action-stability">{stabilityText}</span>
        </div>
        {edge.reason && (
          <div className="signal-reason">{edge.reason}</div>
        )}
      </div>

      <div className="prediction-comparison">
        <div className="comparison-item">
          <div className="comparison-label">Model Prediction</div>
          <div className="comparison-value">{modelUpPercent}% UP</div>
        </div>
        <div className="comparison-item">
          <div className="comparison-label">Market Odds</div>
          <div className="comparison-value">{marketUpPercent}% UP</div>
        </div>
        <div className="comparison-item edge-item">
          <div className="comparison-label">Edge</div>
          <div className={`comparison-value edge-value ${edgeColor}`}>
            {edgePercent > 0 ? '+' : ''}{edgePercent}%
          </div>
        </div>
      </div>

      <div className="edge-details">
        <div className="edge-item">
          <div className="edge-label">UP Edge</div>
          <div className={`edge-value ${edgeUp >= 0 ? 'positive' : 'negative'}`}>
            {edgeUpPercent > 0 ? '+' : ''}{edgeUpPercent}%
          </div>
        </div>
        <div className="edge-item">
          <div className="edge-label">DOWN Edge</div>
          <div className={`edge-value ${edgeDown >= 0 ? 'positive' : 'negative'}`}>
            {edgeDownPercent > 0 ? '+' : ''}{edgeDownPercent}%
          </div>
        </div>
      </div>

      {signal?.text && (
        <div className="signal-analysis">
          <h3>Analysis</h3>
          <div className="analysis-text">
            {signal.text.split('\n').map((line, idx) => (
              <div key={idx}>{line}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default TradingSignal;

