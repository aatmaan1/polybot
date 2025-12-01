import React, { useState, useEffect } from 'react';
import { Responsive, WidthProvider } from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import './DraggableDashboard.css';

const ResponsiveGridLayout = WidthProvider(Responsive);

function DraggableDashboard({ children, layouts, onLayoutChange }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div style={{ width: '100%', minHeight: '600px', position: 'relative' }}>
      <ResponsiveGridLayout
        className="layout"
        layouts={layouts}
        breakpoints={{ lg: 1200, md: 996, sm: 768, xs: 480, xxs: 0 }}
        cols={{ lg: 12, md: 10, sm: 6, xs: 4, xxs: 2 }}
        rowHeight={80}
        isDraggable={true}
        isResizable={true}
        onLayoutChange={onLayoutChange}
        measureBeforeMount={false}
        useCSSTransforms={mounted}
        compactType="vertical"
        preventCollision={false}
        margin={[10, 10]}
        width={typeof window !== 'undefined' ? window.innerWidth : 1200}
      >
        {children}
      </ResponsiveGridLayout>
    </div>
  );
}

export default DraggableDashboard;

