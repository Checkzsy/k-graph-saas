import React, { useEffect, useMemo, useRef, useState } from 'react';
import { computeLayout3D, project3D } from '../../shared/graph-math.js';

export function GraphCanvas3D({
  graph,
  diff = null,
  selectedId = null,
  onSelectNode,
}) {
  const canvasRef = useRef(null);
  const projectedRef = useRef([]);
  const [yaw, setYaw] = useState(0.55);
  const [pitch, setPitch] = useState(0.28);
  const [zoom, setZoom] = useState(1.05);
  const [autoSpin, setAutoSpin] = useState(true);
  const dragRef = useRef(null);

  const layout3D = useMemo(
    () => computeLayout3D(graph.nodes, graph.edges, 210),
    [graph.nodes, graph.edges],
  );

  useEffect(() => {
    if (!autoSpin) return undefined;
    let rafId;
    const tick = () => {
      if (!dragRef.current) {
        setYaw((y) => y + 0.0045);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [autoSpin]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect.width));
    const height = Math.max(320, Math.floor(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const projected = new Map();
    for (const node of graph.nodes) {
      const pt = layout3D.get(node.id);
      if (!pt) continue;
      projected.set(node.id, { node, ...project3D(pt, yaw, pitch, width, height, zoom) });
    }

    // Draw edges first
    for (const edge of graph.edges) {
      const a = projected.get(edge.source);
      const b = projected.get(edge.target);
      if (!a || !b) continue;
      const key = `${edge.source}::${edge.label}::${edge.target}`;
      const isAdded = diff?.addedEdgeKeys?.has(key);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = isAdded ? 'rgba(52, 211, 153, 0.85)' : 'rgba(148, 163, 184, 0.34)';
      ctx.lineWidth = isAdded ? 2.1 : 1.1;
      ctx.stroke();
    }

    // Depth-sort nodes back-to-front
    const sorted = Array.from(projected.values()).sort((a, b) => b.z - a.z);
    projectedRef.current = sorted;

    for (const item of sorted) {
      const { node, x, y, scale } = item;
      const isAdded = diff?.addedNodeIds?.has(node.id);
      const isSelected = selectedId === node.id;
      const r = Math.max(4.5, Math.min(18, (isSelected ? 12 : 8.5) * scale));

      const fill = isAdded ? '#10b981' : isSelected ? '#22d3ee' : '#6366f1';
      ctx.beginPath();
      ctx.arc(x, y, r * 1.9, 0, Math.PI * 2);
      ctx.fillStyle = isAdded ? 'rgba(16, 185, 129, 0.22)' : 'rgba(99, 102, 241, 0.16)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = isSelected ? 2 : 1;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      if (scale > 0.72 || isSelected || isAdded) {
        ctx.font = `${isSelected ? '600 ' : ''}11px -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.fillStyle = '#e2e8f0';
        ctx.textAlign = 'center';
        const label = node.name.length > 14 ? `${node.name.slice(0, 14)}…` : node.name;
        ctx.fillText(label, x, y + r + 13);
      }
    }
  }, [graph.nodes, graph.edges, layout3D, yaw, pitch, zoom, diff, selectedId]);

  const onMouseDown = (event) => {
    dragRef.current = { x: event.clientX, y: event.clientY, moved: false };
  };

  const onMouseMove = (event) => {
    if (!dragRef.current) return;
    const dx = event.clientX - dragRef.current.x;
    const dy = event.clientY - dragRef.current.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) dragRef.current.moved = true;
    dragRef.current.x = event.clientX;
    dragRef.current.y = event.clientY;
    setYaw((v) => v + dx * 0.008);
    setPitch((v) => Math.max(-1.4, Math.min(1.4, v + dy * 0.008)));
  };

  const onMouseUp = (event) => {
    const wasClick = dragRef.current && !dragRef.current.moved;
    dragRef.current = null;
    if (!wasClick || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const cx = event.clientX - rect.left;
    const cy = event.clientY - rect.top;
    // Check front-to-back
    const hit = [...projectedRef.current].reverse().find((item) => {
      const dist = Math.hypot(item.x - cx, item.y - cy);
      return dist <= Math.max(12, 11 * item.scale);
    });
    if (hit) onSelectNode?.(hit.node);
  };

  const onWheel = (event) => {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.08 : 0.92;
    setZoom((z) => Math.max(0.45, Math.min(2.6, Number((z * factor).toFixed(2)))));
  };

  return (
    <div className="kg-canvas-wrap" style={{ cursor: 'grab' }}>
      <div className="kg-canvas-stats">
        3D 球面图谱 · {graph.nodes.length} 实体 · {graph.edges.length} 关系 · 拖拽旋转 / 滚轮缩放
      </div>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: '100%', display: 'block' }}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={() => { dragRef.current = null; }}
        onWheel={onWheel}
      />
      <div className="kg-canvas-toolbar">
        <button type="button" className="kg-btn" onClick={() => setAutoSpin((s) => !s)}>
          {autoSpin ? '暂停自转' : '开启自转'}
        </button>
        <button type="button" className="kg-btn" onClick={() => { setYaw(0.55); setPitch(0.28); setZoom(1.05); }}>
          重置视角
        </button>
      </div>
    </div>
  );
}
