import { useRef, useState, useCallback, useEffect } from "react";

export function useContainerHeight<T extends HTMLElement = HTMLDivElement>(): {
  containerRef: React.RefCallback<T>;
  height: number;
} {
  const [height, setHeight] = useState(0);
  const observerRef = useRef<ResizeObserver | null>(null);

  const containerRef = useCallback((node: T | null) => {
    if (observerRef.current) {
      observerRef.current.disconnect();
      observerRef.current = null;
    }

    if (node) {
      observerRef.current = new ResizeObserver((entries) => {
        // One observed node, so at most one entry per callback.
        for (const entry of entries) {
          setHeight(Math.floor(entry.contentRect.height));
        }
      });
      observerRef.current.observe(node);
    }
  }, []);

  useEffect(() => {
    return () => {
      observerRef.current?.disconnect();
    };
  }, []);

  return { containerRef, height };
}
