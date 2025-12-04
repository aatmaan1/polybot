import React from 'react';
import './TradingSignal.css';

function TradingSignal({ prediction, edge, signal, mindSignal, modelInfo, isLoading, hasMarket, isRunning, dataStaleAt }) {
  if (isLoading && hasMarket) {
    return (
      <div className="trading-signal">
        <h2>🧠 POLYBOT-MIND</h2>
        <div className="signal-empty">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center' }}>
            <div className="loading-spinner-small"></div>
            <p>Analyzing market...</p>
          </div>
        </div>
      </div>
    );
  }
  
  if (!prediction || !edge) {
    return (
      <div className="trading-signal">
        <h2>🧠 POLYBOT-MIND</h2>
        <div className="signal-empty">
          {hasMarket ? (
            <>
              <p>Waiting for signal data...</p>
              <p style={{ fontSize: '11px', color: '#999', marginTop: '8px' }}>
                POLYBOT-MIND FINAL will analyze the market
              </p>
            </>
          ) : (
            <>
              <p>Start the bot to see trading signals</p>
              <p style={{ fontSize: '11px', color: '#999', marginTop: '8px' }}>
                Data-driven signals from POLYBOT-MIND FINAL will appear here
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  // Use POLYBOT-MIND signal if available
  const hasMindSignal = mindSignal && mindSignal.direction;
  
  // POLYBOT-MIND specific data
  const mindDirection = mindSignal?.direction || null;
  const mindConfidence = mindSignal?.confidence || 0;
  const mindRule = mindSignal?.rule || 'NO_SIGNAL';
  const mindEntry = mindSignal?.entry || 0;
  const mindTarget = mindSignal?.target || 1.0;
  const mindStopLoss = mindSignal?.stopLoss;
  const mindReasoning = mindSignal?.reasoning || [];
  const mindWarnings = mindSignal?.warnings || [];

  // Legacy data (fallback)
  const pUp = prediction.pUp ?? 0.5;
  const modelUpPercent = (pUp * 100).toFixed(1);
  const pmUp = edge.pmUp ?? 0.5;
  const marketUpPercent = (pmUp * 100).toFixed(1);
  
  const edgeDiff = pUp - pmUp;
  const edgePercent = (edgeDiff * 100).toFixed(1);
  const edgeColor = Math.abs(edgeDiff) < 0.02 ? 'neutral' : edgeDiff > 0 ? 'positive' : 'negative';

  // Use MIND signal action if available, otherwise fall back to edge
  const action = hasMindSignal 
    ? (mindDirection === 'UP' ? 'BUY_UP' : mindDirection === 'DOWN' ? 'BUY_DOWN' : 'NO_TRADE')
    : (edge.action || 'NO_TRADE');
  const actionColor = action === 'BUY_UP' ? 'up' : action === 'BUY_DOWN' ? 'down' : 'neutral';
  const actionIcon = action === 'BUY_UP' ? '🟢' : action === 'BUY_DOWN' ? '🔴' : '⏸';
  const actionText = action === 'BUY_UP' ? 'BUY UP' : action === 'BUY_DOWN' ? 'BUY DOWN' : 'NO TRADE';
  
  // Stability based on confidence
  const isStable = hasMindSignal ? mindConfidence >= 0.65 : edge.stable;
  const stabilityText = isStable ? '(CONFIRMED)' : '(waiting...)';

  // Check if data is stale (bot stopped)
  const isStale = !isRunning && dataStaleAt;
  const staleAge = isStale ? Math.floor((Date.now() - dataStaleAt) / 1000) : 0;

  // Strategy display name
  const getStrategyName = (rule) => {
    if (rule?.includes('EARLY_BIRD')) return '🐦 Early Bird';
    if (rule?.includes('CONSOLIDATION')) return '🎯 Consolidation';
    if (rule?.includes('SPREAD_FILTER')) return '⚠️ Spread Filter';
    return rule || 'Analyzing...';
  };

  return (
    <div className={`trading-signal ${isStale ? 'data-stale' : ''}`}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <h2>🧠 POLYBOT-MIND</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {modelInfo && (
            <span className="model-badge" title={`${modelInfo.name} v${modelInfo.version}`}>
              FINAL
            </span>
          )}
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
      
      {/* Main Signal */}
      <div className="signal-action">
        <div className={`action-badge ${actionColor}`}>
          <span className="action-icon">{actionIcon}</span>
          <span className="action-text">{actionText}</span>
          <span className="action-stability">{stabilityText}</span>
        </div>
      </div>

      {/* POLYBOT-MIND Signal Details */}
      {hasMindSignal && (
        <div className="mind-signal-details">
          <div className="mind-strategy">
            <span className="strategy-label">Strategy:</span>
            <span className="strategy-name">{getStrategyName(mindRule)}</span>
          </div>
          
          <div className="mind-metrics">
            <div className="mind-metric">
              <div className="metric-label">Confidence</div>
              <div className={`metric-value ${mindConfidence >= 0.7 ? 'high' : mindConfidence >= 0.5 ? 'medium' : 'low'}`}>
                {(mindConfidence * 100).toFixed(0)}%
              </div>
            </div>
            <div className="mind-metric">
              <div className="metric-label">Entry</div>
              <div className="metric-value">{(mindEntry * 100).toFixed(1)}%</div>
            </div>
            <div className="mind-metric">
              <div className="metric-label">Target</div>
              <div className="metric-value target">{(mindTarget * 100).toFixed(0)}%</div>
            </div>
            <div className="mind-metric">
              <div className="metric-label">Stop</div>
              <div className="metric-value stop">{mindStopLoss ? `${(mindStopLoss * 100).toFixed(0)}%` : 'NONE'}</div>
            </div>
          </div>
          
          {/* Reasoning */}
          {mindReasoning.length > 0 && (
            <div className="mind-reasoning">
              {mindReasoning.map((reason, idx) => (
                <div key={idx} className="reason-item">{reason}</div>
              ))}
            </div>
          )}
          
          {/* Warnings */}
          {mindWarnings.length > 0 && (
            <div className="mind-warnings">
              {mindWarnings.map((warning, idx) => (
                <div key={idx} className="warning-item">{warning}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Market Comparison */}
      <div className="prediction-comparison">
        <div className="comparison-item">
          <div className="comparison-label">Model</div>
          <div className="comparison-value">{modelUpPercent}% UP</div>
        </div>
        <div className="comparison-item">
          <div className="comparison-label">Market</div>
          <div className="comparison-value">{marketUpPercent}% UP</div>
        </div>
        <div className="comparison-item edge-item">
          <div className="comparison-label">Edge</div>
          <div className={`comparison-value edge-value ${edgeColor}`}>
            {edgePercent > 0 ? '+' : ''}{edgePercent}%
          </div>
        </div>
      </div>

      {/* Model Info Footer */}
      {modelInfo && (
        <div className="model-info-footer">
          <div className="model-features">
            {modelInfo.features?.slice(0, 2).map((feature, idx) => (
              <span key={idx} className="feature-tag">{feature}</span>
            ))}
          </div>
        </div>
      )}

      {/* Legacy Analysis (if no MIND signal) */}
      {!hasMindSignal && signal?.text && (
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
