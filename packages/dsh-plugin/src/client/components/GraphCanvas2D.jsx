import React, { useMemo, useState } from 'react';
import { computeLayout2D } from '../../shared/graph-math.js';

const TYPE_PALETTE = ['#6366f1', '#06b6d4', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899'];

function colorForType(type) {
  const text = String(type || 'Entity');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return TYPE_PALETTE[hash % TYPE_PALETTE.length];
}

export function GraphCanvas2D({
  graph,
  selectedId,
  highlightedNodeIds = new Set(),
  highlightedEdgeIds = new Set(),
  activeStepEdgeId = null,
  onSelectNode,
  onSelectEdge,
}) {
  const width = 920;
  const height = 560;
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(null);

  const positions = useMemo(
    () => computeLayout2D(graph.nodes, graph.edges, width, height),
    [graph.nodes, graph.edges],
  );

  const hasPathHighlight = highlightedNodeIds.size > 0;

  const handleMouseDown = (event) => {
    if (event.target.closest('[data-kg-interactive="true"]')) return;
    setDragging({ x: event.clientX - pan.x, y: event.clientY - pan.y });
  };

  const handleMouseMove = (event) => {
    if (!dragging) return;
    setPan({ x: event.clientX - dragging.x, y: event.clientY - dragging.y });
  };

  const handleMouseUp = () => setDragging(null);

  const handleWheel = (event) => {
    event.preventDefault();
    const delta = event.deltaY < 0 ? 1.1 : 0.9;
    setZoom((z) => Math.max(0.35, Math.min(3.2, Number((z * delta).toFixed(2)))));
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div
      className="kg-canvas-wrap"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onWheel={handleWheel}
      style={{ cursor: dragging ? 'grabbing' : 'grab' }}
    >
      <div className="kg-canvas-stats">
        2D 实体图谱 · {graph.nodes.length} 节点 · {graph.edges.length} 关系 · 缩放 {Math.round(zoom * 100)}%
      </div>

      <svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet">
        <defs>
          <marker id="kg-arrow" viewBox="0 0 10 10" refX="21" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="rgba(148, 163, 184, 0.7)" />
          </marker>
          <marker id="kg-arrow-hi" viewBox="0 0 10 10" refX="21" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#22d3ee" />
          </marker>
        </defs>

        <g transform={`translate(${pan.x + width / 2 * (1 - zoom)}, ${pan.y + height / 2 * (1 - zoom)}) scale(${zoom})`}>
          {graph.edges.map((edge) => {
            const a = positions.get(edge.source);
            const b = positions.get(edge.target);
            if (!a || !b) return null;
            const isHighlighted = highlightedEdgeIds.has(edge.id);
            const isActiveStep = activeStepEdgeId === edge.id;
            const isSelected = selectedId === edge.id;
            const opacity = hasPathHighlight ? (isHighlighted ? 0.98 : 0.16) : 0.62;
            const stroke = isActiveStep ? '#f59e0b' : isHighlighted || isSelected ? '#22d3ee' : 'rgba(148, 163, 184, 0.55)';
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2;
            return (
              <g
                key={edge.id}
                data-kg-interactive="true"
                onClick={() => onSelectEdge?.(edge)}
                style={{ cursor: 'pointer', opacity }}
              >
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={stroke}
                  strokeWidth={isActiveStep ? 3.5 : isHighlighted || isSelected ? 2.4 : 1.25}
                  markerEnd={isHighlighted || isSelected ? 'url(#kg-arrow-hi)' : 'url(#kg-arrow)'}
                />
                {(isHighlighted || isSelected || graph.edges.length <= 45) && (
                  <text
                    x={mx}
                    y={my - 4}
                    textAnchor="middle"
                    fontSize="10"
                    fill={isActiveStep ? '#fbbf24' : isHighlighted ? '#67e8f9' : '#94a3b8'}
                  >
                    {edge.label.length > 18 ? `${edge.label.slice(0, 18)}…` : edge.label}
                  </text>
                )}
              </g>
            );
          })}

          {graph.nodes.map((node) => {
            const p = positions.get(node.id);
            if (!p) return null;
            const isSelected = selectedId === node.id;
            const isHighlighted = highlightedNodeIds.has(node.id);
            const opacity = hasPathHighlight ? (isHighlighted ? 1 : 0.25) : 1;
            const fill = colorForType(node.type);
            const r = isSelected || isHighlighted ? 13 : 10;
            return (
              <g
                key={node.id}
                data-kg-interactive="true"
                transform={`translate(${p.x}, ${p.y})`}
                onClick={() => onSelectNode?.(node)}
                style={{ cursor: 'pointer', opacity }}
              >
                {(isSelected || isHighlighted) && (
                  <circle r={r + 6} fill="none" stroke="#22d3ee" strokeWidth="2" strokeDasharray="3 2" />
                )}
                <circle r={r} fill={fill} stroke="#ffffff" strokeWidth={isSelected ? 2.4 : 1.2} />
                <text
                  y={r + 14}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight={isSelected || isHighlighted ? '600' : '400'}
                  fill="#e2e8f0"
                >
                  {node.name.length > 16 ? `${node.name.slice(0, 16)}…` : node.name}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      <div className="kg-canvas-toolbar">
        <button type="button" className="kg-btn" onClick={() => setZoom((z) => Math.min(3.2, Number((z * 1.2).toFixed(2))))}>+</button>
        <button type="button" className="kg-btn" onClick={() => setZoom((z) => Math.max(0.35, Number((z / 1.2).toFixed(2))))}>-</button>
        <button type="button" className="kg-btn" onClick={resetView}>适配全图</button>
      </div>
    </div>
  );
}
