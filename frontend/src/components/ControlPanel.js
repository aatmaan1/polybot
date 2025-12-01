import React, { useState, useEffect } from 'react';
import './ControlPanel.css';

function ControlPanel({ status, onStart, onStop, isStarting }) {
  const [timeframe, setTimeframe] = useState('15m');
  const [tradingEnabled, setTradingEnabled] = useState(false);
  const [timeframes, setTimeframes] = useState([]);

  useEffect(() => {
    fetch('http://localhost:3001/api/timeframes')
      .then(res => res.json())
      .then(data => setTimeframes(data))
      .catch(err => console.error('Error fetching timeframes:', err));
  }, []);

  // Sync timeframe with status when bot is running
  useEffect(() => {
    if (status?.isRunning && status?.selectedTimeframe) {
      setTimeframe(status.selectedTimeframe);
    }
  }, [status?.isRunning, status?.selectedTimeframe]);

  const handleStart = (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    console.log('[ControlPanel] handleStart called with:', { timeframe, tradingEnabled });
    if (onStart) {
      onStart(timeframe, tradingEnabled);
    } else {
      console.error('[ControlPanel] onStart handler not provided');
    }
  };

  return (
    <div className="control-panel">
      <h2>⚙️ Control Panel</h2>
      
      {!status?.isRunning ? (
        <div 
          className="control-form"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {isStarting ? (
            <div className="control-loading">
              <div className="loading-spinner-small"></div>
              <p style={{ fontSize: '12px', color: '#666', marginTop: '8px' }}>
                Starting bot with {timeframes.find(tf => tf.value === timeframe)?.label || timeframe} timeframe...
              </p>
              <div className="form-group" style={{ marginTop: '16px', opacity: 0.6 }}>
                <label>Timeframe</label>
                <select
                  value={timeframe}
                  disabled={true}
                  style={{ cursor: 'not-allowed' }}
                >
                  {timeframes.map(tf => (
                    <option key={tf.value} value={tf.value}>{tf.label}</option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <>
              <div className="form-group">
                <label>Timeframe</label>
                <select
                  value={timeframe}
                  onChange={(e) => {
                    e.stopPropagation();
                    setTimeframe(e.target.value);
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  disabled={status?.isRunning || isStarting}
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
                    onChange={(e) => {
                      e.stopPropagation();
                      setTradingEnabled(e.target.checked);
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    disabled={status?.isRunning || isStarting}
                  />
                  <span>Enable Live Trading (⚠️ Real Money)</span>
                </label>
              </div>

              <button
                className="btn btn-start"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  console.log('[ControlPanel] Start button clicked');
                  handleStart(e);
                }}
                onMouseDown={(e) => e.stopPropagation()}
                disabled={status?.isRunning || isStarting}
                type="button"
              >
                🚀 Start Bot
              </button>
            </>
          )}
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
          <div 
            style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              className="btn btn-stop"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                console.log('[ControlPanel] Stop button clicked');
                if (onStop) {
                  onStop();
                } else {
                  console.error('[ControlPanel] onStop handler not provided');
                }
              }}
              onMouseDown={(e) => e.stopPropagation()}
              type="button"
            >
              ⏹️ Stop Bot
            </button>
            <button
              className="btn btn-stop"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                console.log('[ControlPanel] Restart button clicked');
                if (onStop) {
                  onStop();
                  // Wait a bit then refresh to allow restart
                  setTimeout(() => {
                    window.location.reload();
                  }, 1500);
                } else {
                  console.error('[ControlPanel] onStop handler not provided');
                }
              }}
              onMouseDown={(e) => e.stopPropagation()}
              type="button"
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

