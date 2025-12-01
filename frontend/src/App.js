import React, { useState, useEffect } from 'react';
import './App.css';
import DraggableDashboard from './components/DraggableDashboard';
import ControlPanel from './components/ControlPanel';
import Portfolio from './components/Portfolio';
import MarketInfo from './components/MarketInfo';
import TradingSignal from './components/TradingSignal';
import RecentTrades from './components/RecentTrades';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:3001';

function App() {
  const [status, setStatus] = useState(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  
  // Default layouts for the draggable grid
  const [layouts, setLayouts] = useState({
    lg: [
      { i: 'control', x: 9, y: 0, w: 3, h: 5, minW: 2, minH: 3 },
      { i: 'portfolio', x: 0, y: 0, w: 5, h: 4, minW: 3, minH: 3 },
      { i: 'market', x: 5, y: 0, w: 4, h: 4, minW: 3, minH: 3 },
      { i: 'signal', x: 0, y: 4, w: 5, h: 4, minW: 3, minH: 3 },
      { i: 'trades', x: 5, y: 4, w: 4, h: 4, minW: 3, minH: 3 }
    ],
    md: [
      { i: 'control', x: 6, y: 0, w: 4, h: 5, minW: 3, minH: 3 },
      { i: 'portfolio', x: 0, y: 0, w: 6, h: 4, minW: 4, minH: 3 },
      { i: 'market', x: 0, y: 4, w: 6, h: 4, minW: 4, minH: 3 },
      { i: 'signal', x: 0, y: 8, w: 6, h: 4, minW: 4, minH: 3 },
      { i: 'trades', x: 0, y: 12, w: 6, h: 4, minW: 4, minH: 3 }
    ],
    sm: [
      { i: 'control', x: 0, y: 0, w: 6, h: 3, minW: 4, minH: 2 },
      { i: 'portfolio', x: 0, y: 3, w: 6, h: 3, minW: 4, minH: 2 },
      { i: 'market', x: 0, y: 6, w: 6, h: 3, minW: 4, minH: 2 },
      { i: 'signal', x: 0, y: 9, w: 6, h: 3, minW: 4, minH: 2 },
      { i: 'trades', x: 0, y: 12, w: 6, h: 3, minW: 4, minH: 2 }
    ],
    xs: [
      { i: 'control', x: 0, y: 0, w: 4, h: 3, minW: 2, minH: 2 },
      { i: 'portfolio', x: 0, y: 3, w: 4, h: 3, minW: 2, minH: 2 },
      { i: 'market', x: 0, y: 6, w: 4, h: 3, minW: 2, minH: 2 },
      { i: 'signal', x: 0, y: 9, w: 4, h: 3, minW: 2, minH: 2 },
      { i: 'trades', x: 0, y: 12, w: 4, h: 3, minW: 2, minH: 2 }
    ],
    xxs: [
      { i: 'control', x: 0, y: 0, w: 2, h: 3, minW: 2, minH: 2 },
      { i: 'portfolio', x: 0, y: 3, w: 2, h: 3, minW: 2, minH: 2 },
      { i: 'market', x: 0, y: 6, w: 2, h: 3, minW: 2, minH: 2 },
      { i: 'signal', x: 0, y: 9, w: 2, h: 3, minW: 2, minH: 2 },
      { i: 'trades', x: 0, y: 12, w: 2, h: 3, minW: 2, minH: 2 }
    ]
  });

  // Load saved layout from localStorage
  useEffect(() => {
    const savedLayouts = localStorage.getItem('dashboard-layouts');
    if (savedLayouts) {
      try {
        setLayouts(JSON.parse(savedLayouts));
      } catch (e) {
        console.error('Error loading saved layouts:', e);
      }
    }
  }, []);

  // Save layout to localStorage when it changes
  const handleLayoutChange = (currentLayout, allLayouts) => {
    setLayouts(allLayouts);
    localStorage.setItem('dashboard-layouts', JSON.stringify(allLayouts));
  };

  // Fetch initial status
  useEffect(() => {
    fetchStatus();
  }, []);

  // WebSocket connection
  useEffect(() => {
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsHost = process.env.REACT_APP_WS_URL || 'localhost:3001';
    const ws = new WebSocket(`${wsProtocol}//${wsHost}`);

    ws.onopen = () => {
      console.log('WebSocket connected');
      setWsConnected(true);
      setError(null);
    };

    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'state') {
          setStatus(message.data);
          setLoading(false);
        } else if (message.type === 'update') {
          // Merge update into status
          setStatus(prev => ({
            ...prev,
            ...message.data,
            lastUpdate: message.data.timestamp
          }));
        } else if (message.type === 'started' || message.type === 'stopped') {
          setStatus(message.data);
        }
      } catch (err) {
        console.error('Error parsing WebSocket message:', err);
      }
    };

    ws.onerror = (error) => {
      console.error('WebSocket error:', error);
      setError('WebSocket connection error');
    };

    ws.onclose = () => {
      console.log('WebSocket disconnected');
      setWsConnected(false);
      // Attempt to reconnect after 3 seconds
      setTimeout(() => {
        // Reconnect will be handled by useEffect
      }, 3000);
    };

    return () => {
      ws.close();
    };
  }, []);

  // Poll for status if WebSocket is not connected
  useEffect(() => {
    if (!wsConnected) {
      const interval = setInterval(() => {
        fetchStatus();
      }, 5000);
      return () => clearInterval(interval);
    }
  }, [wsConnected]);

  const fetchStatus = async () => {
    try {
      const response = await fetch(`${API_URL}/api/status`);
      if (response.ok) {
        const data = await response.json();
        setStatus(data);
        setError(null);
      } else {
        setError('Failed to fetch status');
      }
    } catch (err) {
      console.error('Error fetching status:', err);
      setError('Connection error');
    } finally {
      setLoading(false);
    }
  };

  const handleStart = async (timeframe, tradingEnabled) => {
    try {
      setError(null); // Clear previous errors
      const response = await fetch(`${API_URL}/api/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ timeframe, tradingEnabled }),
      });
      
      const data = await response.json();
      
      if (response.ok) {
        setStatus(data.state);
        setError(null);
      } else {
        const errorMsg = data.error || data.message || 'Failed to start bot';
        setError(errorMsg);
        console.error('Bot start error:', errorMsg, data);
      }
    } catch (err) {
      console.error('Error starting bot:', err);
      setError(`Failed to start bot: ${err.message}`);
    }
  };

  const handleStop = async () => {
    try {
      const response = await fetch(`${API_URL}/api/stop`, {
        method: 'POST',
      });
      if (response.ok) {
        const data = await response.json();
        setStatus(data.state);
        setError(null);
      } else {
        setError('Failed to stop bot');
      }
    } catch (err) {
      console.error('Error stopping bot:', err);
      setError('Failed to stop bot');
    }
  };

  if (loading) {
    return (
      <div className="app-loading">
        <div className="loading-spinner"></div>
        <p>Loading Polybot Dashboard...</p>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-content">
          <h1>🤖 Polybot Live Dashboard</h1>
          <div className="header-status">
            <span className={`status-indicator ${wsConnected ? 'connected' : 'disconnected'}`}>
              {wsConnected ? '🟢 Connected' : '🔴 Disconnected'}
            </span>
            {status?.isRunning && (
              <span className="status-badge running">RUNNING</span>
            )}
            {status?.tradingEnabled && (
              <span className="status-badge trading">LIVE TRADING</span>
            )}
            {!status?.tradingEnabled && status?.isRunning && (
              <span className="status-badge paper">PAPER TRADING</span>
            )}
          </div>
        </div>
      </header>

      {error && (
        <div className="error-banner">
          <span>⚠️ {error}</span>
          <button onClick={() => setError(null)}>×</button>
        </div>
      )}

      <main className="app-main">
        <DraggableDashboard layouts={layouts} onLayoutChange={handleLayoutChange}>
          {/* Control Panel - Draggable and resizable */}
          <div key="control" className="dashboard-section">
            <ControlPanel
              status={status}
              onStart={handleStart}
              onStop={handleStop}
            />
          </div>

          {/* Portfolio - Draggable and resizable */}
          <div key="portfolio" className="dashboard-section">
            <Portfolio walletStatus={status?.walletStatus} />
          </div>

          {/* Market Info - Draggable and resizable */}
          <div key="market" className="dashboard-section">
            <MarketInfo
              market={status?.currentMarket}
              currentPrice={status?.currentPrice}
              timeframe={status?.selectedTimeframe}
            />
          </div>

          {/* Trading Signal - Draggable and resizable */}
          <div key="signal" className="dashboard-section">
            <TradingSignal
              prediction={status?.prediction}
              edge={status?.edge}
              signal={status?.signal}
            />
          </div>

          {/* Recent Trades - Draggable and resizable */}
          <div key="trades" className="dashboard-section">
            <RecentTrades trades={status?.recentTrades || []} />
          </div>
        </DraggableDashboard>
      </main>
    </div>
  );
}

export default App;

