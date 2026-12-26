import { useEffect, useState, useRef, useMemo } from "react";

interface LazyGridProps {
  items: any[];
  renderItem: (item: any, index: number) => React.ReactNode;
  className?: string;
  itemHeight?: number;
  containerClassName?: string;
}

export function LazyGrid({ 
  items, 
  renderItem, 
  className = "",
  itemHeight = 280,
  containerClassName = ""
}: LazyGridProps) {
  const [visibleRange, setVisibleRange] = useState({ start: 0, end: 20 });
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerHeight, setContainerHeight] = useState(0);

  // Calculate how many items we can show based on viewport
  const itemsPerRow = useMemo(() => {
    if (!containerRef.current) return 4;
    const containerWidth = containerRef.current.offsetWidth;
    const itemWidth = 280; // Approximate item width including gap
    return Math.floor(containerWidth / itemWidth) || 1;
  }, []);

  const rowHeight = itemHeight + 24; // item height + gap
  const totalRows = Math.ceil(items.length / itemsPerRow);
  const totalHeight = totalRows * rowHeight;

  // Update visible range based on scroll position
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateVisibleRange = () => {
      const scrollTop = container.scrollTop;
      const containerHeight = container.offsetHeight;
      
      const startRow = Math.floor(scrollTop / rowHeight);
      const endRow = Math.ceil((scrollTop + containerHeight) / rowHeight);
      
      // Add buffer for smooth scrolling
      const buffer = 2;
      const bufferedStart = Math.max(0, startRow - buffer);
      const bufferedEnd = Math.min(totalRows, endRow + buffer);
      
      const start = bufferedStart * itemsPerRow;
      const end = Math.min(items.length, bufferedEnd * itemsPerRow);
      
      setVisibleRange({ start, end });
    };

    const handleScroll = () => {
      requestAnimationFrame(updateVisibleRange);
    };

    const handleResize = () => {
      setContainerHeight(container.offsetHeight);
      updateVisibleRange();
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleResize);
    
    // Initial calculation
    handleResize();

    return () => {
      container.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
    };
  }, [items.length, itemsPerRow, rowHeight, totalRows]);

  const visibleItems = useMemo(() => {
    return items.slice(visibleRange.start, visibleRange.end).map((item, index) => ({
      item,
      globalIndex: visibleRange.start + index
    }));
  }, [items, visibleRange]);

  const offsetY = Math.floor(visibleRange.start / itemsPerRow) * rowHeight;

  return (
    <div 
      ref={containerRef}
      className={`${containerClassName} overflow-auto`}
      style={{ height: containerHeight || '70vh' }}
    >
      <div style={{ height: totalHeight, position: 'relative' }}>
        <div 
          className={className}
          style={{ 
            transform: `translateY(${offsetY}px)`,
            position: 'absolute',
            width: '100%'
          }}
        >
          {visibleItems.map(({ item, globalIndex }) => (
            <div key={item.id || globalIndex}>
              {renderItem(item, globalIndex)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}