import React, { useState, useEffect, useCallback, useRef } from 'react';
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
  const [marketLoading, setMarketLoading] = useState(false);
  const [currentMarketId, setCurrentMarketId] = useState(null);
  const [isStarting, setIsStarting] = useState(false);
  
  // Use refs to prevent WebSocket recreation on every render
  const wsRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);
  const isConnectingRef = useRef(false);
  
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

  // Fetch status function - memoized to avoid unnecessary re-renders
  const fetchStatus = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/status`);
      if (response.ok) {
        const data = await response.json();
        const marketId = data.currentMarket?.id || data.currentMarket?.marketId;
        
        // Preserve stopped state - if bot was stopped, keep dataStaleAt
        setStatus(prev => {
          const wasStopped = !prev?.isRunning && prev?.dataStaleAt;
          const isNowStopped = !data.isRunning;
          
          // If bot was stopped and is still stopped, preserve the stale timestamp
          if (wasStopped && isNowStopped) {
            return {
              ...data,
              dataStaleAt: prev.dataStaleAt // Keep the original stale timestamp
            };
          }
          
          // Check if market changed
          if (marketId && marketId !== currentMarketId) {
            console.log('[Frontend] Market changed on status fetch, clearing stale data');
            setCurrentMarketId(marketId);
            // Clear stale data when market changes - smooth transition without loading
            return {
              ...data,
              prediction: null,
              signal: null,
              edge: null
            };
          } else if (!marketId && currentMarketId) {
            // Market was cleared
            setCurrentMarketId(null);
            return data;
          } else {
            // Same market, just update smoothly
            return data;
          }
        });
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
  }, [currentMarketId]);

  // Fetch initial status
  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  // WebSocket connection - only create once, reconnect on close
  useEffect(() => {
    // Don't create if already connecting or connected
    if (isConnectingRef.current || (wsRef.current && wsRef.current.readyState === WebSocket.OPEN)) {
      return;
    }

    // Clear any pending reconnection
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }

    isConnectingRef.current = true;

    // Determine WebSocket URL based on environment
    let wsUrl;
    if (process.env.REACT_APP_WS_URL) {
      // If REACT_APP_WS_URL is set, use it (may include protocol)
      wsUrl = process.env.REACT_APP_WS_URL.startsWith('ws://') || process.env.REACT_APP_WS_URL.startsWith('wss://')
        ? process.env.REACT_APP_WS_URL
        : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${process.env.REACT_APP_WS_URL}`;
    } else {
      // Fallback: derive from API_URL or use localhost
      const apiUrl = process.env.REACT_APP_API_URL || 'http://localhost:3001';
      const url = new URL(apiUrl);
      const wsProtocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      wsUrl = `${wsProtocol}//${url.host}`;
    }

    console.log('[WebSocket] Connecting to:', wsUrl);
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log('[WebSocket] Connected');
      isConnectingRef.current = false;
      setWsConnected(true);
      setError(null);
    };

    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        if (message.type === 'state') {
          const marketId = message.data.currentMarket?.id || message.data.currentMarket?.marketId;
          if (marketId) {
            setCurrentMarketId(marketId);
          } else {
            setCurrentMarketId(null);
          }
          // Preserve stopped state if bot was stopped
          setStatus(prev => {
            const wasStopped = !prev?.isRunning && prev?.dataStaleAt;
            const isNowStopped = !message.data.isRunning;
            
            if (wasStopped && isNowStopped) {
              // Keep the stopped state and stale timestamp
              return {
                ...message.data,
                dataStaleAt: prev.dataStaleAt
              };
            }
            return message.data;
          });
          setLoading(false);
        } else if (message.type === 'update') {
          // Don't process updates if bot is stopped - preserve stopped state
          setStatus(prev => {
            if (!prev?.isRunning && prev?.dataStaleAt) {
              // Bot is stopped, don't update - keep stopped state
              return prev;
            }
            
            // Bot is running, process update normally - smooth update without loading states
            const newMarketId = message.data.market?.id || message.data.market?.marketId;
            const prevMarketId = prev?.currentMarket?.id || prev?.currentMarket?.marketId;
            
            if (newMarketId && newMarketId !== prevMarketId) {
              // Market changed - only show loading briefly, then smooth transition
              console.log('[Frontend] Market changed, clearing stale data');
              setCurrentMarketId(newMarketId);
              // Clear stale prediction/signal data when market changes
              // Don't set marketLoading - let data update smoothly
              return {
                ...prev,
                ...message.data,
                prediction: null,
                signal: null,
                edge: null,
                currentPrice: message.data.currentPrice || prev?.currentPrice,
                market: message.data.market,
                lastUpdate: message.data.timestamp
              };
            } else {
              // Normal update - merge smoothly without loading indicators
              return {
                ...prev,
                ...message.data,
                lastUpdate: message.data.timestamp
              };
            }
          });
        } else if (message.type === 'market_changing') {
          console.log('[Frontend] Market changing:', message.data);
          // Clear stale data when market is changing - smooth transition
          setStatus(prev => ({
            ...prev,
            prediction: null,
            signal: null,
            edge: null,
            currentMarket: null
          }));
        } else if (message.type === 'started') {
          const marketId = message.data.currentMarket?.id || message.data.currentMarket?.marketId;
          setCurrentMarketId(marketId);
          setStatus(message.data);
        } else if (message.type === 'stopped') {
          // Mark as stopped but keep all data - smooth transition
          setStatus(prev => ({
            ...prev,
            ...message.data,
            isRunning: false,
            dataStaleAt: Date.now() // Mark when data became stale
          }));
        }
      } catch (err) {
        console.error('Error parsing WebSocket message:', err);
      }
    };

    ws.onerror = (error) => {
      console.error('[WebSocket] Error:', error);
      isConnectingRef.current = false;
      setError('WebSocket connection error');
    };

    ws.onclose = () => {
      console.log('[WebSocket] Disconnected');
      isConnectingRef.current = false;
      setWsConnected(false);
      wsRef.current = null;
      
      // Attempt to reconnect after 3 seconds (only if not already reconnecting)
      if (!reconnectTimeoutRef.current) {
        reconnectTimeoutRef.current = setTimeout(() => {
          reconnectTimeoutRef.current = null;
          // Trigger reconnection by updating a dependency
          setWsConnected(prev => !prev); // Toggle to trigger useEffect
        }, 3000);
      }
    };

    return () => {
      // Cleanup on unmount
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      isConnectingRef.current = false;
    };
  }, [wsConnected]); // Only depend on wsConnected to trigger reconnection

  // Poll for status if WebSocket is not connected (every 0.5 seconds)
  useEffect(() => {
    if (!wsConnected) {
      const interval = setInterval(() => {
        fetchStatus();
      }, 500);
      return () => clearInterval(interval);
    }
  }, [wsConnected, fetchStatus]);
  
  // Detect market changes and clear stale data
  useEffect(() => {
    if (status?.currentMarket) {
      const marketId = status.currentMarket.id || status.currentMarket.marketId;
      if (marketId && marketId !== currentMarketId) {
        console.log('[Frontend] Market ID changed, clearing stale data');
        setMarketLoading(true);
        setCurrentMarketId(marketId);
        // Clear stale prediction/signal data
        setStatus(prev => ({
          ...prev,
          prediction: null,
          signal: null,
          edge: null
        }));
      }
    }
  }, [status?.currentMarket, currentMarketId]);

  const handleStart = async (timeframe, tradingEnabled) => {
    try {
      setError(null); // Clear previous errors
      setIsStarting(true); // Show starting state
      setLoading(true); // Show overall loading
      console.log('[Frontend] Starting bot with:', { timeframe, tradingEnabled });
      
      // Clear previous market data immediately
      setCurrentMarketId(null);
      setStatus(prev => ({
        ...prev,
        currentMarket: null,
        prediction: null,
        signal: null,
        edge: null,
        currentPrice: null,
        isRunning: false, // Clear running state while starting
        dataStaleAt: undefined // Clear stale marker
      }));
      
      const response = await fetch(`${API_URL}/api/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ timeframe, tradingEnabled }),
      });
      
      const data = await response.json();
      console.log('[Frontend] Start response:', data);
      
      if (response.ok) {
        console.log('[Frontend] Bot started successfully');
        const marketId = data.state?.currentMarket?.id || data.state?.currentMarket?.marketId;
        setCurrentMarketId(marketId);
        setStatus({
          ...data.state,
          dataStaleAt: undefined // Clear stale marker when starting
        });
        setError(null);
        setIsStarting(false);
        setLoading(false);
        // Force a status refresh after a short delay to get fresh data
        setTimeout(() => {
          fetchStatus();
        }, 2000);
      } else {
        const errorMsg = data.error || data.message || 'Failed to start bot';
        setError(errorMsg);
        setIsStarting(false);
        setLoading(false);
        console.error('[Frontend] Bot start error:', errorMsg, data);
      }
    } catch (err) {
      console.error('[Frontend] Error starting bot:', err);
      setError(`Failed to start bot: ${err.message}`);
      setIsStarting(false);
      setLoading(false);
    }
  };

  const handleStop = async () => {
    try {
      setError(null);
      console.log('[Frontend] Stopping bot...');
      const response = await fetch(`${API_URL}/api/stop`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      
      const data = await response.json();
      
      if (response.ok) {
        console.log('[Frontend] Bot stopped successfully:', data);
        // Keep all data but mark as stopped/stale - no glitch, just status change
        setStatus(prev => ({
          ...prev,
          isRunning: false,
          dataStaleAt: Date.now() // Mark when data became stale
        }));
        setError(null);
        // No need to refresh - just update the status
      } else {
        const errorMsg = data.error || data.message || 'Failed to stop bot';
        setError(errorMsg);
        console.error('[Frontend] Stop error:', errorMsg, data);
      }
    } catch (err) {
      console.error('[Frontend] Error stopping bot:', err);
      setError(`Failed to stop bot: ${err.message}`);
    }
  };

  const handleExitPosition = async (direction, size) => {
    try {
      setError(null);
      console.log(`[Frontend] Exiting position: ${direction} ${size}`);
      const response = await fetch(`${API_URL}/api/exit-position`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ direction, size }),
      });
      
      const data = await response.json();
      
      if (response.ok) {
        console.log('[Frontend] Position exited successfully:', data);
        // Refresh status to get updated trades
        await fetchStatus();
      } else {
        const errorMsg = data.error || data.message || 'Failed to exit position';
        setError(errorMsg);
        console.error('[Frontend] Exit position error:', errorMsg, data);
      }
    } catch (err) {
      console.error('[Frontend] Error exiting position:', err);
      setError(`Failed to exit position: ${err.message}`);
    }
  };

  const handleExitAll = async () => {
    try {
      setError(null);
      console.log('[Frontend] Exiting all positions...');
      const response = await fetch(`${API_URL}/api/exit-all`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      
      const data = await response.json();
      
      if (response.ok) {
        console.log('[Frontend] All positions exited successfully:', data);
        // Refresh status to get updated trades
        await fetchStatus();
      } else {
        const errorMsg = data.error || data.message || 'Failed to exit all positions';
        setError(errorMsg);
        console.error('[Frontend] Exit all error:', errorMsg, data);
      }
    } catch (err) {
      console.error('[Frontend] Error exiting all positions:', err);
      setError(`Failed to exit all positions: ${err.message}`);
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
          <h1>🧠 Polybot Mind Dashboard</h1>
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
              isStarting={isStarting}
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
              isLoading={isStarting}
              isRunning={status?.isRunning}
              dataStaleAt={status?.dataStaleAt}
            />
          </div>

          {/* Trading Signal - Draggable and resizable */}
          <div key="signal" className="dashboard-section">
            <TradingSignal
              prediction={status?.prediction}
              edge={status?.edge}
              signal={status?.signal}
              mindSignal={status?.mindSignal}
              modelInfo={status?.modelInfo}
              isLoading={isStarting}
              hasMarket={!!status?.currentMarket}
              isRunning={status?.isRunning}
              dataStaleAt={status?.dataStaleAt}
            />
          </div>

          {/* Recent Trades - Draggable and resizable */}
          <div key="trades" className="dashboard-section">
            <RecentTrades 
              trades={status?.recentTrades || []} 
              isRunning={status?.isRunning}
              dataStaleAt={status?.dataStaleAt}
              tradingEnabled={status?.tradingEnabled}
              onExitPosition={handleExitPosition}
              onExitAll={handleExitAll}
            />
          </div>
        </DraggableDashboard>
      </main>
    </div>
  );
}

export default App;

