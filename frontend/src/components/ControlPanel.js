import React, { useState, useEffect } from 'react';
import './ControlPanel.css';

function ControlPanel({ status, onStart, onStop }) {
  const [timeframe, setTimeframe] = useState('15m');
  const [tradingEnabled, setTradingEnabled] = useState(false);
  const [timeframes, setTimeframes] = useState([]);

  useEffect(() => {
    fetch('http://localhost:3001/api/timeframes')
      .then(res => res.json())
      .then(data => setTimeframes(data))
      .catch(err => console.error('Error fetching timeframes:', err));
  }, []);

  const handleStart = () => {
    onStart(timeframe, tradingEnabled);
  };

  return (
    <div className="control-panel">
      <h2>⚙️ Control Panel</h2>
      
      {!status?.isRunning ? (
        <div className="control-form">
          <div className="form-group">
            <label>Timeframe</label>
            <select
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
              disabled={status?.isRunning}
            >
              {timeframes.map(tf => (
                <option key={tf.value} value={tf.value}>{tf.label}</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={tradingEnabled}
                onChange={(e) => setTradingEnabled(e.target.checked)}
                disabled={status?.isRunning}
              />
              <span>Enable Live Trading (⚠️ Real Money)</span>
            </label>
          </div>

          <button
            className="btn btn-start"
            onClick={handleStart}
            disabled={status?.isRunning}
          >
            🚀 Start Bot
          </button>
        </div>
      ) : (
        <div className="control-status">
          <div className="status-info">
            <div className="info-item">
              <span className="info-label">Timeframe:</span>
              <span className="info-value">{status.selectedTimeframe}</span>
            </div>
            <div className="info-item">
              <span className="info-label">Mode:</span>
              <span className={`info-value ${status.tradingEnabled ? 'trading' : 'paper'}`}>
                {status.tradingEnabled ? 'LIVE TRADING' : 'PAPER TRADING'}
              </span>
            </div>
            {status.currentMarket && (
              <div className="info-item">
                <span className="info-label">Market:</span>
                <span className="info-value">
                  {status.currentMarket.question || status.currentMarket.slug || 'N/A'}
                </span>
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: '12px' }}>
            <button
              className="btn btn-stop"
              onClick={onStop}
            >
              ⏹️ Stop Bot
            </button>
            <button
              className="btn btn-stop"
              onClick={() => {
                onStop();
                setTimeout(() => {
                  // Allow user to restart with new settings
                  window.location.reload();
                }, 1000);
              }}
              style={{ background: '#f5f5f5', color: '#000000', border: '1px solid #e5e5e5' }}
            >
              🔄 Restart
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default ControlPanel;

