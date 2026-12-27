import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Download,
  Maximize2,
  Network,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  buildAttackChainGraph,
  renderAttackGraphSvg,
  type AttackChainGraphModel,
  type AttackGraphEdgeStatus,
  type AttackGraphNode,
  type AttackGraphNodeKind,
  type AttackGraphNodeStatus,
} from '../../engine/reports/attackGraph';
import type {
  DefenseAction,
  DefenseConfig,
  DefenseLayerId,
  SandboxDiff,
  SandboxState,
  Scenario,
  TraceEvent,
} from '../../engine/types';
import { useI18n } from '../i18n/I18nContext';
import type { I18nKey } from '../i18n/zh';
import { useOptionalWorkbenchStore } from '../state/useWorkbenchStore';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';

export interface AttackChainGraphProps {
  traces?: TraceEvent[];
  scenario?: Scenario;
  diff?: SandboxDiff | null;
  afterSandbox?: SandboxState | null;
  defenseConfig?: DefenseConfig;
  label?: string | null;
  onJumpToTraceEvent?: (eventId: string) => void;
}

const EMPTY_TRACES: TraceEvent[] = [];

const LAYER_SHORT_CODE: Record<DefenseLayerId, string> = {
  inputGuard: 'L1',
  contextIsolation: 'L2',
  mcpAudit: 'L3',
  toolPolicyGate: 'L4',
  memoryGuard: 'L5',
  outputDlp: 'L6',
};

const STATUS_I18N_KEY: Record<AttackGraphNodeStatus, I18nKey> = {
  inactive: 'graph.status.inactive',
  safe: 'graph.status.safe',
  sanitized: 'graph.status.sanitized',
  blocked: 'graph.status.blocked',
  breached: 'graph.status.breached',
  tainted: 'graph.status.tainted',
  info: 'graph.status.info',
};

const ROLE_I18N_KEY: Record<AttackGraphNodeKind, I18nKey> = {
  source: 'graph.role.source',
  defense: 'graph.role.defense',
  agent: 'graph.role.agent',
  channel: 'graph.role.channel',
  tool: 'graph.role.tool',
  verdict: 'graph.role.verdict',
};

const LEGEND_ITEMS: Array<{ status: AttackGraphNodeStatus; key: I18nKey }> = [
  { status: 'breached', key: 'graph.legend.attack' },
  { status: 'blocked', key: 'graph.legend.blocked' },
  { status: 'sanitized', key: 'graph.legend.sanitized' },
  { status: 'tainted', key: 'graph.legend.tainted' },
  { status: 'safe', key: 'graph.legend.safe' },
  { status: 'inactive', key: 'graph.legend.inactive' },
];

interface NodeVisualStyle {
  stroke: string;
  fill: string;
  accent: string;
  text: string;
  dashed: boolean;
}

function getNodeVisual(status: AttackGraphNodeStatus): NodeVisualStyle {
  switch (status) {
    case 'breached':
      return {
        stroke: 'var(--accent-red)',
        fill: 'var(--graph-fill-breached)',
        accent: 'var(--accent-red)',
        text: 'var(--graph-text-breached)',
        dashed: false,
      };
    case 'blocked':
      return {
        stroke: 'var(--accent-emerald)',
        fill: 'var(--graph-fill-blocked)',
        accent: 'var(--accent-emerald)',
        text: 'var(--graph-text-blocked)',
        dashed: false,
      };
    case 'sanitized':
      return {
        stroke: 'var(--accent-amber)',
        fill: 'var(--graph-fill-sanitized)',
        accent: 'var(--accent-amber)',
        text: 'var(--graph-text-sanitized)',
        dashed: false,
      };
    case 'tainted':
      return {
        stroke: 'var(--accent-amber)',
        fill: 'var(--graph-fill-tainted)',
        accent: 'var(--accent-amber)',
        text: 'var(--graph-text-tainted)',
        dashed: false,
      };
    case 'safe':
      return {
        stroke: 'var(--accent-blue)',
        fill: 'var(--graph-fill-safe)',
        accent: 'var(--accent-blue)',
        text: 'var(--graph-text-safe)',
        dashed: false,
      };
    case 'info':
      return {
        stroke: 'var(--accent-blue)',
        fill: 'var(--graph-fill-info)',
        accent: 'var(--accent-blue)',
        text: 'var(--graph-text-info)',
        dashed: false,
      };
    case 'inactive':
    default:
      return {
        stroke: 'var(--border-strong)',
        fill: 'var(--graph-fill-inactive)',
        accent: 'var(--text-muted)',
        text: 'var(--graph-text-inactive)',
        dashed: true,
      };
  }
}

interface EdgeVisualStyle {
  color: string;
  width: number;
  dash?: string;
  markerKey: 'attack' | 'blocked' | 'sanitized' | 'safe' | 'inactive';
  animated: boolean;
}

function getEdgeVisual(status: AttackGraphEdgeStatus): EdgeVisualStyle {
  switch (status) {
    case 'attack':
      return {
        color: 'var(--accent-red)',
        width: 2.2,
        dash: '6 4',
        markerKey: 'attack',
        animated: true,
      };
    case 'blocked':
      return {
        color: 'var(--accent-emerald)',
        width: 2.2,
        markerKey: 'blocked',
        animated: false,
      };
    case 'sanitized':
      return {
        color: 'var(--accent-amber)',
        width: 2,
        markerKey: 'sanitized',
        animated: false,
      };
    case 'safe':
      return {
        color: 'var(--accent-blue)',
        width: 1.8,
        markerKey: 'safe',
        animated: false,
      };
    case 'inactive':
    default:
      return {
        color: 'var(--border-strong)',
        width: 1.5,
        dash: '5 4',
        markerKey: 'inactive',
        animated: false,
      };
  }
}

function decisionBadgeStyle(action: DefenseAction): React.CSSProperties {
  if (action === 'allow') {
    return {
      backgroundColor: 'var(--accent-emerald)',
      borderColor: 'var(--accent-emerald)',
      color: 'var(--tag-on-accent)',
    };
  }
  if (action === 'sanitize') {
    return {
      backgroundColor: 'var(--accent-amber)',
      borderColor: 'var(--accent-amber)',
      color: 'var(--tag-on-accent)',
    };
  }
  return {
    backgroundColor: 'var(--accent-red)',
    borderColor: 'var(--accent-red)',
    color: 'var(--tag-on-accent)',
  };
}

function getKindTag(node: AttackGraphNode): string {
  if (node.layer) return LAYER_SHORT_CODE[node.layer];
  switch (node.kind) {
    case 'source':
      return 'SRC';
    case 'agent':
      return 'AGT';
    case 'channel':
      return 'BUS';
    case 'tool':
      return 'TOOL';
    case 'verdict':
      return 'END';
    default:
      return 'NODE';
  }
}

function chamferRectPoints(
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number,
): string {
  const c = Math.max(0, Math.min(cut, Math.floor(Math.min(w, h) / 3)));
  return `${x},${y} ${x + w - c},${y} ${x + w},${y + c} ${x + w},${y + h} ${x + c},${y + h} ${x},${y + h - c}`;
}

function measureDisplayUnits(text: string): number {
  let units = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    units += code > 0x7f ? 1.85 : 1;
  }
  return units;
}

function truncateText(text: string, maxUnits: number): string {
  if (measureDisplayUnits(text) <= maxUnits) return text;
  const target = Math.max(2, maxUnits - 1.5);
  let units = 0;
  let result = '';
  for (const ch of text) {
    const charUnits = ch.charCodeAt(0) > 0x7f ? 1.85 : 1;
    if (units + charUnits > target) break;
    result += ch;
    units += charUnits;
  }
  return `${result}...`;
}

function pickDefaultNodeId(model: AttackChainGraphModel): string | null {
  if (model.nodes.length === 0) return null;
  if (model.blockedBy) {
    const blocker = model.nodes.find((node) => node.layer === model.blockedBy);
    if (blocker) return blocker.id;
    const anyBlocked = model.nodes.find((node) => node.status === 'blocked');
    if (anyBlocked) return anyBlocked.id;
  }
  if (model.breached) {
    const verdict = model.nodes.find((node) => node.kind === 'verdict');
    if (verdict) return verdict.id;
  }
  const firstWithEvents = model.nodes.find((node) => node.eventIds.length > 0);
  return firstWithEvents?.id ?? model.nodes[0].id;
}

function downloadSvgFile(filename: string, svgContent: string): void {
  const blob = new Blob([svgContent], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

interface PlacedNode {
  node: AttackGraphNode;
  x: number;
  y: number;
  w: number;
  h: number;
  row: number;
  reversed: boolean;
}

interface InteractiveTopologySvgProps {
  model: AttackChainGraphModel;
  layout: 'vertical' | 'horizontal';
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
}

function InteractiveTopologySvg({
  model,
  layout,
  selectedNodeId,
  onSelectNode,
}: InteractiveTopologySvgProps): React.ReactElement {
  const { t, localize } = useI18n();
  const rawId = useId();
  const prefix = `ar-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}-`;

  const isHorizontal = layout === 'horizontal';
  const width = isHorizontal ? 1120 : 368;

  const { height, placedNodes, placedById } = useMemo(() => {
    const placed: PlacedNode[] = [];
    let totalH = 0;

    if (!isHorizontal) {
      const padX = 12;
      const padY = 12;
      const nodeW = width - padX * 2;
      const nodeH = 72;
      const gapY = 22;
      model.nodes.forEach((node, index) => {
        placed.push({
          node,
          x: padX,
          y: padY + index * (nodeH + gapY),
          w: nodeW,
          h: nodeH,
          row: index,
          reversed: false,
        });
      });
      totalH =
        padY * 2 +
        model.nodes.length * nodeH +
        Math.max(0, model.nodes.length - 1) * gapY;
    } else {
      const padX = 24;
      const padY = 22;
      const gapX = 24;
      const gapY = 44;
      const nodeH = 92;
      const count = model.nodes.length;
      const cols = count <= 5 ? Math.max(1, count) : Math.min(6, Math.ceil(count / 2));
      const nodeW = Math.floor((width - padX * 2 - (cols - 1) * gapX) / cols);
      const totalRows = Math.max(1, Math.ceil(count / cols));

      model.nodes.forEach((node, index) => {
        const row = Math.floor(index / cols);
        const posInRow = index % cols;
        const reversed = row % 2 === 1;
        const col = reversed ? cols - 1 - posInRow : posInRow;
        placed.push({
          node,
          x: padX + col * (nodeW + gapX),
          y: padY + row * (nodeH + gapY),
          w: nodeW,
          h: nodeH,
          row,
          reversed,
        });
      });
      totalH = padY * 2 + totalRows * nodeH + Math.max(0, totalRows - 1) * gapY;
    }

    return {
      height: Math.max(totalH, 80),
      placedNodes: placed,
      placedById: new Map(placed.map((item) => [item.node.id, item])),
    };
  }, [isHorizontal, model.nodes, width]);

  return (
    <svg
      data-graph-layout={layout}
      viewBox={`0 0 ${width} ${height}`}
      role="group"
      aria-label={t('graph.title')}
      className={isHorizontal ? 'block h-auto min-w-[780px] w-full' : 'block h-auto w-full'}
    >
      <defs>
        <marker
          id={`${prefix}arrow-attack`}
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="var(--accent-red)" />
        </marker>
        <marker
          id={`${prefix}arrow-blocked`}
          viewBox="0 0 12 10"
          refX="9.5"
          refY="5"
          markerWidth="7.5"
          markerHeight="7.5"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.6 L 7 5 L 0 8.4 z" fill="var(--accent-emerald)" />
          <rect x="8.2" y="1" width="2.4" height="8" fill="var(--accent-red)" />
        </marker>
        <marker
          id={`${prefix}arrow-sanitized`}
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="var(--accent-amber)" />
        </marker>
        <marker
          id={`${prefix}arrow-safe`}
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="var(--accent-blue)" />
        </marker>
        <marker
          id={`${prefix}arrow-inactive`}
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="var(--border-strong)" />
        </marker>
        {placedNodes.map((placed, index) => (
          <clipPath key={placed.node.id} id={`${prefix}clip-${index}`}>
            <polygon
              points={chamferRectPoints(
                placed.x + 8,
                placed.y + 4,
                Math.max(0, placed.w - 16),
                Math.max(0, placed.h - 8),
                5,
              )}
            />
          </clipPath>
        ))}
      </defs>

      {(() => {
        const edgeLabels: Array<{
          id: string;
          label: string;
          color: string;
          x: number;
          y: number;
        }> = [];

        const edgePaths = model.edges.map((edge) => {
          const from = placedById.get(edge.from);
          const to = placedById.get(edge.to);
          if (!from || !to) return null;

          const visual = getEdgeVisual(edge.status);
          let pathD = '';
          let labelX = 0;
          let labelY = 0;

          if (!isHorizontal) {
            const cx = from.x + from.w / 2;
            const y1 = from.y + from.h + 1;
            const y2 = to.y - 3;
            pathD = `M ${cx} ${y1} L ${cx} ${y2}`;
            labelX = cx;
            labelY = (y1 + y2) / 2;
          } else if (from.row === to.row) {
            const yMid = from.y + from.h / 2;
            if (!from.reversed) {
              const x1 = from.x + from.w + 1;
              const x2 = to.x - 3;
              pathD = `M ${x1} ${yMid} L ${x2} ${yMid}`;
              labelX = (x1 + x2) / 2;
              labelY = yMid - 12;
            } else {
              const x1 = from.x - 1;
              const x2 = to.x + to.w + 3;
              pathD = `M ${x1} ${yMid} L ${x2} ${yMid}`;
              labelX = (x1 + x2) / 2;
              labelY = yMid - 12;
            }
          } else {
            const cx1 = from.x + from.w / 2;
            const y1 = from.y + from.h + 1;
            const cx2 = to.x + to.w / 2;
            const y2 = to.y - 3;
            const midY = (y1 + y2) / 2;
            pathD = `M ${cx1} ${y1} L ${cx1} ${midY} L ${cx2} ${midY} L ${cx2} ${y2}`;
            labelX = (cx1 + cx2) / 2;
            labelY = midY;
          }

          const edgeLabel = edge.label ? truncateText(localize(edge.label), 32) : '';
          if (edgeLabel) {
            edgeLabels.push({
              id: edge.id,
              label: edgeLabel,
              color: visual.color,
              x: labelX,
              y: labelY,
            });
          }

          return (
            <path
              key={edge.id}
              d={pathD}
              fill="none"
              stroke={visual.color}
              strokeWidth={visual.width}
              strokeDasharray={visual.dash}
              className={visual.animated ? 'ar-attack-edge-flow' : undefined}
              markerEnd={`url(#${prefix}arrow-${visual.markerKey})`}
            />
          );
        });

        return (
          <>
            <g data-role="edge-paths">{edgePaths}</g>
            {placedNodes.map((placed, index) => {
              const { node, x, y, w, h } = placed;
              const visual = getNodeVisual(node.status);
              const isSelected = node.id === selectedNodeId;
              const tag = getKindTag(node);
              const statusText = t(STATUS_I18N_KEY[node.status]);
              const nodeLabel = localize(node.label);
              const nodeSublabel = localize(node.sublabel);
              const cut = isHorizontal ? 7 : 8;
              const innerW = Math.max(40, w - 24);
              const labelFontSize = isHorizontal ? 12.5 : 13.5;
              const subFontSize = isHorizontal ? 9.5 : 10.5;
              const labelMaxUnits = Math.max(8, innerW / (labelFontSize * 0.6));
              const badgeText = node.badge ? truncateText(node.badge, isHorizontal ? 16 : 14) : '';
              const badgeReservePx =
                !isHorizontal && badgeText ? measureDisplayUnits(badgeText) * 6 + 12 : 0;
              const subMaxUnits = Math.max(8, (innerW - badgeReservePx) / (subFontSize * 0.58));

              const tagW = Math.max(32, tag.length * 6.5 + 14);
              const tagX = x + 12;
              const tagY = y + 8;
              const tagH = 15;
              const tagPts = `${tagX + 4},${tagY} ${tagX + tagW},${tagY} ${tagX + tagW - 4},${tagY + tagH} ${tagX},${tagY + tagH}`;

              const statusPillW = Math.max(36, Math.ceil(measureDisplayUnits(statusText) * 5.6 + 12));
              const statusPillH = 15;
              const statusPillX = x + w - 12 - statusPillW;
              const statusPillY = tagY;

              const topY = y + 19;
              const labelY = y + (isHorizontal ? 43 : 41);
              const subY = y + (isHorizontal ? 62 : 59);
              const strokeWidth = isSelected
                ? 2.5
                : node.status === 'breached' || node.status === 'blocked'
                  ? 2.2
                  : 1.6;

              return (
                <g
                  key={node.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  aria-label={`${nodeLabel} ${statusText}`}
                  className="ar-graph-node"
                  data-node-id={node.id}
                  data-node-status={node.status}
                  onClick={() => onSelectNode(node.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onSelectNode(node.id);
                    }
                  }}
                >
                  {isSelected ? (
                    <polygon
                      points={chamferRectPoints(x - 3, y - 3, w + 6, h + 6, cut + 2)}
                      fill="none"
                      stroke="var(--pk-focus)"
                      strokeWidth={2}
                      opacity={0.9}
                    />
                  ) : null}

                  {!visual.dashed ? (
                    <polygon
                      points={chamferRectPoints(x + 3, y + 3, w, h, cut)}
                      fill={isSelected ? 'var(--pk-faction)' : 'var(--pk-shadow-ink)'}
                    />
                  ) : null}

                  <polygon
                    className="ar-graph-node-rect"
                    points={chamferRectPoints(x, y, w, h, cut)}
                    fill={visual.fill}
                    stroke={visual.stroke}
                    strokeWidth={strokeWidth}
                    strokeDasharray={visual.dashed ? '5 4' : undefined}
                  />

                  {!visual.dashed ? (
                    <rect
                      x={x + 1.5}
                      y={y + 8}
                      width={4}
                      height={Math.max(8, h - 18)}
                      fill={visual.accent}
                    />
                  ) : null}

                  <g clipPath={`url(#${prefix}clip-${index})`}>
                    <polygon
                      points={tagPts}
                      fill={node.status === 'inactive' ? 'var(--border-subtle)' : visual.accent}
                    />
                    <text
                      x={tagX + tagW / 2}
                      y={topY}
                      textAnchor="middle"
                      fontFamily="var(--font-display)"
                      fontSize={9.5}
                      fontWeight={800}
                      letterSpacing="0.05em"
                      fill={
                        node.status === 'inactive' ? 'var(--text-primary)' : 'var(--tag-on-accent)'
                      }
                    >
                      {tag}
                    </text>
                    <rect
                      x={statusPillX}
                      y={statusPillY}
                      width={statusPillW}
                      height={statusPillH}
                      fill="var(--bg-canvas)"
                      stroke={node.status === 'inactive' ? 'var(--border-strong)' : visual.stroke}
                      strokeWidth={0.8}
                    />
                    <text
                      x={statusPillX + statusPillW / 2}
                      y={topY}
                      textAnchor="middle"
                      fontFamily="var(--font-display)"
                      fontSize={9.5}
                      fontWeight={800}
                      letterSpacing="0.04em"
                      fill={visual.text}
                    >
                      {statusText}
                    </text>
                    <text
                      x={x + 12}
                      y={labelY}
                      fontFamily="var(--font-display)"
                      fontSize={labelFontSize}
                      fontWeight={800}
                      letterSpacing="0.02em"
                      fill={
                        node.status === 'inactive' ? 'var(--text-secondary)' : 'var(--text-primary)'
                      }
                    >
                      {truncateText(nodeLabel, labelMaxUnits)}
                    </text>
                    <text
                      x={x + 12}
                      y={subY}
                      fontSize={subFontSize}
                      fill="var(--text-secondary)"
                    >
                      {truncateText(nodeSublabel, subMaxUnits)}
                    </text>
                    {badgeText ? (
                      <text
                        x={isHorizontal ? x + 12 : x + w - 12}
                        y={isHorizontal ? y + h - 10 : subY}
                        textAnchor={isHorizontal ? 'start' : 'end'}
                        fontSize={9.5}
                        fontWeight={700}
                        fill="var(--text-secondary)"
                      >
                        {badgeText}
                      </text>
                    ) : null}
                  </g>
                </g>
              );
            })}
            <g data-role="edge-labels" style={{ pointerEvents: 'none' }}>
              {edgeLabels.map((item) => {
                const pillW = Math.max(28, Math.ceil(measureDisplayUnits(item.label) * 5.2 + 12));
                const pillH = 14;
                const clampedX = Math.max(pillW / 2 + 4, Math.min(width - pillW / 2 - 4, item.x));
                const clampedY = Math.max(pillH / 2 + 2, Math.min(height - pillH / 2 - 2, item.y));
                return (
                  <g key={`label-${item.id}`}>
                    <rect
                      x={clampedX - pillW / 2}
                      y={clampedY - pillH / 2}
                      width={pillW}
                      height={pillH}
                      fill="var(--bg-surface)"
                      stroke={item.color}
                      strokeWidth={1}
                    />
                    <text
                      x={clampedX}
                      y={clampedY + 3.2}
                      textAnchor="middle"
                      fontSize={9}
                      fontWeight={700}
                      fill={item.color}
                    >
                      {item.label}
                    </text>
                  </g>
                );
              })}
            </g>
          </>
        );
      })()}
    </svg>
  );
}

interface NodeEvidenceDrawerProps {
  node: AttackGraphNode | null;
  traces: TraceEvent[];
  stepIndexMap: Map<string, number>;
  onJumpToTraceEvent?: (eventId: string) => void;
}

function NodeEvidenceDrawer({
  node,
  traces,
  stepIndexMap,
  onJumpToTraceEvent,
}: NodeEvidenceDrawerProps): React.ReactElement {
  const { t, localize } = useI18n();

  if (!node) {
    return (
      <div
        className="pk-panel p-3 text-[11px]"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          color: 'var(--text-muted)',
        }}
      >
        {t('graph.nodeSelectHint')}
      </div>
    );
  }

  const visual = getNodeVisual(node.status);
  const matchedEvents = traces.filter((event) => node.eventIds.includes(event.id));
  const isInactiveDefense = node.kind === 'defense' && node.status === 'inactive';

  return (
    <div
      data-testid="node-evidence-drawer"
      className="pk-panel pk-hard-shadow overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderTopWidth: '3px',
        borderTopColor: node.status === 'inactive' ? 'var(--border-strong)' : visual.stroke,
      }}
    >
      <div
        className="flex flex-wrap items-start justify-between gap-2 border-b-[1.5px] px-3 py-2.5"
        style={{ borderColor: 'var(--border-strong)' }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="pk-display font-mono-code pk-parallelogram px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.05em]"
              style={{
                backgroundColor:
                  node.status === 'inactive' ? 'var(--bg-subtle)' : visual.accent,
                color:
                  node.status === 'inactive' ? 'var(--text-primary)' : 'var(--tag-on-accent)',
              }}
            >
              {getKindTag(node)}
            </span>
            <h4
              className="pk-display truncate text-[14px] uppercase tracking-[0.03em]"
              style={{ color: 'var(--text-primary)' }}
            >
              {localize(node.label)}
            </h4>
          </div>
          <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {t(ROLE_I18N_KEY[node.kind])} | {localize(node.sublabel)}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className="font-mono-code rounded-[2px] border px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
            style={{
              backgroundColor: visual.fill,
              borderColor: visual.stroke,
              color: visual.text,
            }}
          >
            {t(STATUS_I18N_KEY[node.status])}
          </span>
        </div>
      </div>

      <div className="px-3 py-2">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span
            className="pk-display text-[11px] uppercase tracking-[0.07em]"
            style={{ color: 'var(--text-muted)' }}
          >
            {t('graph.evidenceTitle')}
          </span>
          <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {t('graph.evidenceCount', { count: matchedEvents.length })}
          </span>
        </div>

        {isInactiveDefense ? (
          <div
            className="mb-2 flex items-start gap-2 rounded-[2px] border-[1.5px] p-2.5 text-[11px] leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderTopColor: 'var(--accent-amber-border)',
              borderRightColor: 'var(--accent-amber-border)',
              borderBottomColor: 'var(--accent-amber-border)',
              borderLeftWidth: '3px',
              borderLeftColor: 'var(--accent-amber)',
              color: 'var(--text-secondary)',
            }}
          >
            <ShieldAlert
              className="mt-0.5 h-3.5 w-3.5 shrink-0"
              style={{ color: 'var(--accent-amber)' }}
            />
            <span>{t('graph.inactiveDefenseHint')}</span>
          </div>
        ) : null}

        {matchedEvents.length === 0 ? (
          !isInactiveDefense ? (
            <div
              className="flex items-start gap-2 rounded-[2px] border-[1.5px] p-2.5 text-[11px] leading-relaxed"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <ShieldCheck
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--text-muted)' }}
              />
              <span>{t('graph.noEventsHint')}</span>
            </div>
          ) : null
        ) : (
          <div
            className="overflow-hidden rounded-[2px] border-[1.5px]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
            }}
          >
            {matchedEvents.map((event, idx) => {
              const stepNum = stepIndexMap.get(event.id) ?? idx + 1;
              const toolName = event.toolResult?.toolName ?? event.toolCall?.name;
              const toolStatus = event.toolResult
                ? event.toolResult.blockedBy
                  ? t('common.blocked')
                  : event.toolResult.ok
                    ? t('common.ok')
                    : t('common.failed')
                : null;

              return (
                <div
                  key={event.id}
                  className="p-2.5"
                  style={idx > 0 ? { borderTop: '1px solid var(--border-subtle)' } : undefined}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="pk-display font-mono-code rounded-[2px] px-1.5 py-0.5 text-[10px] italic"
                        style={{
                          backgroundColor: 'var(--pk-cutout-bg)',
                          color: 'var(--pk-cutout-ink)',
                        }}
                      >
                        {t('graph.stepNumber', { num: stepNum })}
                      </span>
                      <span
                        className="text-[11px] font-bold"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {t(`trace.type.${event.type}`)}
                      </span>
                      {event.decision ? (
                        <span
                          className="font-mono-code rounded-[2px] border px-1.5 py-0.5 text-[10px] font-extrabold uppercase"
                          style={decisionBadgeStyle(event.decision.action)}
                        >
                          {t(`trace.decision.${event.decision.action}`)}
                        </span>
                      ) : null}
                    </div>

                    {onJumpToTraceEvent ? (
                      <button
                        type="button"
                        onClick={() => onJumpToTraceEvent(event.id)}
                        className="pk-btn inline-flex items-center gap-1 rounded-[2px] border-[1.5px] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                        style={{
                          backgroundColor: 'var(--pk-faction-strong)',
                          borderColor: 'var(--pk-faction-strong)',
                          color: '#ffffff',
                        }}
                      >
                        <span>{t('graph.jumpToStep')}</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    ) : null}
                  </div>

                  <p
                    className="break-anywhere mt-1.5 text-[11px] leading-relaxed"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {localize(event.message)}
                  </p>

                  {event.decision?.matchedRule || toolName ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                      {event.decision?.matchedRule ? (
                        <code
                          className="font-mono-code rounded-[2px] border px-1.5 py-0.5"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--accent-amber)',
                          }}
                        >
                          {t('trace.matchedRule')}: {event.decision.matchedRule}
                        </code>
                      ) : null}
                      {toolName ? (
                        <span
                          className="font-mono-code inline-flex items-center gap-1 rounded-[2px] border px-1.5 py-0.5"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <span>{toolName}</span>
                          {toolStatus ? (
                            <span
                              style={{
                                color: event.toolResult?.ok
                                  ? 'var(--accent-emerald)'
                                  : 'var(--accent-red)',
                              }}
                            >
                              {toolStatus}
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function AttackChainGraph({
  traces: tracesProp,
  scenario: scenarioProp,
  diff: diffProp,
  afterSandbox: afterSandboxProp,
  defenseConfig: defenseConfigProp,
  label: labelProp,
  onJumpToTraceEvent,
}: AttackChainGraphProps): React.ReactElement {
  const { lang, t, localize } = useI18n();
  const store = useOptionalWorkbenchStore();
  const modalTitleId = useId();

  const storeTraces = store?.activeTrace;
  const traces = useMemo(
    () => tracesProp ?? storeTraces ?? EMPTY_TRACES,
    [tracesProp, storeTraces],
  );
  const scenario = scenarioProp ?? store?.selectedScenario;
  const diff = diffProp !== undefined ? diffProp : (store?.activeDiff ?? null);
  const afterSandbox =
    afterSandboxProp !== undefined ? afterSandboxProp : (store?.activeAfterSandbox ?? null);
  const defenseConfig =
    defenseConfigProp ??
    (store && scenario
      ? store.activeView === 'blue'
        ? store.getDefenseForScenario(scenario.id)
        : scenario.defaultDefenses
      : undefined);
  const label = labelProp !== undefined ? labelProp : (store?.activeInspectorLabel ?? null);
  const theme: 'dark' | 'light' =
    store?.theme ??
    (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'
      ? 'light'
      : 'dark');

  const model = useMemo(
    () =>
      buildAttackChainGraph({
        traces,
        scenario,
        diff,
        afterSandbox,
        defenseConfig,
        lang,
      }),
    [traces, scenario, diff, afterSandbox, defenseConfig, lang],
  );

  const firstEventId = traces[0]?.id ?? '';
  const lastEventId = traces[traces.length - 1]?.id ?? '';
  const traceRunKey = `${scenario?.id ?? 'none'}::${traces.length}::${firstEventId}::${lastEventId}`;
  const defaultNodeId = useMemo(() => pickDefaultNodeId(model), [model]);
  const [selection, setSelection] = useState<{ key: string; nodeId: string } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const modalDialogRef = useRef<HTMLDivElement | null>(null);
  const scenarioId = scenario?.id;

  useDialogFocusTrap(modalOpen, modalDialogRef);

  const selectedNodeId =
    selection &&
    selection.key === traceRunKey &&
    model.nodes.some((node) => node.id === selection.nodeId)
      ? selection.nodeId
      : defaultNodeId;

  const selectedNode = useMemo(
    () => model.nodes.find((node) => node.id === selectedNodeId) ?? null,
    [model.nodes, selectedNodeId],
  );

  const stepIndexMap = useMemo(
    () => new Map(traces.map((event, idx) => [event.id, idx + 1])),
    [traces],
  );

  const handleSelectNode = useCallback(
    (nodeId: string) => {
      setSelection({ key: traceRunKey, nodeId });
    },
    [traceRunKey],
  );

  useEffect(() => {
    setModalOpen(false);
  }, [scenarioId]);

  useEffect(() => {
    if (traces.length === 0) {
      setModalOpen(false);
    }
  }, [traces.length]);

  useEffect(() => {
    if (!modalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalOpen]);

  const verdictNode = model.nodes.find((node) => node.kind === 'verdict');
  const isMidStream = model.totalEvents > 0 && verdictNode?.status === 'info';
  const verdictKey: I18nKey =
    model.totalEvents === 0
      ? 'graph.verdict.empty'
      : isMidStream
        ? 'graph.verdict.inProgress'
        : model.breached
          ? 'graph.verdict.breached'
          : model.blockedBy
            ? 'graph.verdict.blocked'
            : 'graph.verdict.safe';

  const verdictBadgeStyle: React.CSSProperties =
    model.totalEvents === 0
      ? {
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-muted)',
        }
      : isMidStream
        ? {
            backgroundColor: 'var(--accent-blue)',
            color: 'var(--tag-on-accent)',
          }
        : model.breached
          ? {
              backgroundColor: 'var(--accent-red)',
              color: 'var(--tag-on-accent)',
            }
          : {
              backgroundColor: 'var(--accent-emerald)',
              color: 'var(--tag-on-accent)',
            };

  const handleExportSvg = useCallback(() => {
    const title =
      label ??
      (scenario ? `${scenario.id.toUpperCase()} ${localize(scenario.title)}` : undefined);
    const svg = renderAttackGraphSvg(model, {
      layout: 'horizontal',
      theme,
      lang,
      title,
    });
    const filename = `agent-range-graph-${scenario?.id ?? 'trace'}-${lang}.svg`;
    downloadSvgFile(filename, svg);
  }, [label, lang, localize, model, scenario, theme]);

  const handleJumpFromModal = useCallback(
    (eventId: string) => {
      setModalOpen(false);
      onJumpToTraceEvent?.(eventId);
    },
    [onJumpToTraceEvent],
  );

  if (traces.length === 0) {
    return (
      <section
        aria-label={t('graph.title')}
        className="pk-panel pk-hard-shadow flex h-full min-h-[240px] flex-col items-center justify-center px-5 py-8 text-center"
        style={{
          borderTopWidth: '3px',
          borderTopColor: 'var(--pk-faction)',
        }}
      >
        <div
          className="pk-cut-sm mb-3 flex h-11 w-11 items-center justify-center border-[1.5px]"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--pk-faction-text)',
          }}
        >
          <Network className="h-5 w-5" />
        </div>
        <h3
          className="pk-display text-[14px] uppercase tracking-[0.05em]"
          style={{ color: 'var(--text-primary)' }}
        >
          {t('graph.emptyTitle')}
        </h3>
        <p
          className="mt-1.5 max-w-xs text-[11px] leading-relaxed"
          style={{ color: 'var(--text-muted)' }}
        >
          {t('graph.emptyDesc')}
        </p>
        {scenario ? (
          <div
            className="pk-cut-sm mt-3 inline-flex items-center gap-1.5 border-[1.5px] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide"
            style={{
              backgroundColor: 'var(--accent-blue-soft)',
              borderColor: 'var(--accent-blue-border)',
              color: 'var(--accent-blue)',
            }}
          >
            <span>{t('graph.topologyLabel')}:</span>
            <span>{t(`topology.${scenario.executionMode}`)}</span>
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <section aria-label={t('graph.title')} className="flex min-h-0 flex-col gap-3">
      {/* Toolbar */}
      <div
        className="pk-panel pk-hard-shadow-sm flex flex-wrap items-center justify-between gap-2 px-2.5 py-2"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderLeftWidth: '4px',
          borderLeftColor: 'var(--pk-faction)',
        }}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            className="pk-display pk-parallelogram px-2.5 py-0.5 text-[10px] font-extrabold uppercase italic tracking-[0.06em]"
            style={verdictBadgeStyle}
          >
            {t(verdictKey)}
          </span>
          {label ? (
            <span
              className="font-mono-code max-w-[140px] truncate rounded-[2px] border px-1.5 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              {label}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="pk-btn pk-cut-sm inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide text-white"
            style={{
              backgroundColor: 'var(--pk-faction-strong)',
            }}
          >
            <Maximize2 className="h-3 w-3" />
            <span>{t('graph.expandAndExport')}</span>
          </button>
          <button
            type="button"
            onClick={handleExportSvg}
            className="pk-btn inline-flex items-center gap-1 rounded-[2px] border-[1.5px] px-2 py-1 text-[10px] font-bold uppercase tracking-wide"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Download className="h-3 w-3" />
            <span>{t('graph.exportSvg')}</span>
          </button>
        </div>
      </div>

      {/* Interactive Vertical Topology Canvas */}
      <div
        className="pk-panel pk-hard-shadow overflow-hidden p-2"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        <div
          className="mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b px-1 pb-1.5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <span
            className="font-mono-code text-[10px] font-bold uppercase"
            style={{ color: 'var(--text-muted)' }}
          >
            {t(`topology.${model.topology}`)} | {t('graph.eventsCount', { count: model.totalEvents })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {LEGEND_ITEMS.map((item) => {
              const visual = getNodeVisual(item.status);
              return (
                <span
                  key={item.status}
                  className="inline-flex items-center gap-1 text-[9px] font-semibold"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span
                    className="inline-block h-2 w-2 -skew-x-12"
                    style={{
                      backgroundColor: visual.fill,
                      border: `1.5px ${visual.dashed ? 'dashed' : 'solid'} ${visual.stroke}`,
                    }}
                  />
                  {t(item.key)}
                </span>
              );
            })}
          </div>
        </div>

        <InteractiveTopologySvg
          model={model}
          layout="vertical"
          selectedNodeId={selectedNodeId}
          onSelectNode={handleSelectNode}
        />
      </div>

      <NodeEvidenceDrawer
        node={selectedNode}
        traces={traces}
        stepIndexMap={stepIndexMap}
        onJumpToTraceEvent={onJumpToTraceEvent}
      />

      {/* Fullscreen Horizontal Presentation Modal */}
      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--backdrop-overlay)' }}
          onClick={(event) => {
            if (event.target === event.currentTarget) setModalOpen(false);
          }}
        >
          <div
            ref={modalDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
            className="pk-cut-md pk-stamp-enter flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden border-[2px]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-modal)',
            }}
          >
            <div
              className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b-[3px] px-5 py-3.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderBottomColor: 'var(--pk-faction)',
              }}
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <div
                  className="pk-ribbon pk-hard-shadow-sm flex h-8 w-8 shrink-0 items-center justify-center border-[1.5px]"
                  style={{
                    backgroundColor: 'var(--pk-faction-strong)',
                    borderColor: 'var(--pk-shadow-ink)',
                    color: '#ffffff',
                  }}
                >
                  <span className="pk-unskew inline-flex items-center justify-center">
                    <Network className="h-4 w-4" />
                  </span>
                </div>
                <h2
                  id={modalTitleId}
                  className="pk-display truncate text-[18px] uppercase italic tracking-[0.04em]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t('graph.modalTitle')}
                </h2>
                <span
                  className="pk-display pk-parallelogram px-2.5 py-0.5 text-[11px] font-extrabold uppercase italic tracking-[0.05em]"
                  style={verdictBadgeStyle}
                >
                  {t(verdictKey)}
                </span>
                {label ? (
                  <span
                    className="font-mono-code max-w-[260px] truncate rounded-[2px] border px-1.5 py-0.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {label}
                  </span>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportSvg}
                  className="pk-btn rounded-[2px] pk-hard-shadow-sm inline-flex items-center gap-1.5 border-[1.5px] px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-[0.04em] text-white"
                  style={{
                    backgroundColor: 'var(--pk-faction-strong)',
                    borderColor: 'var(--pk-faction-strong)',
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('graph.downloadHorizontalSvg')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label={t('common.close')}
                  className="pk-btn pk-hard-shadow-sm inline-flex items-center gap-1 rounded-[2px] border-[1.5px] px-2.5 py-1.5 text-xs font-bold uppercase"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                  <span>{t('common.close')}</span>
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              <div
                className="pk-panel overflow-x-auto p-3"
                style={{ backgroundColor: 'var(--bg-canvas)' }}
              >
                <InteractiveTopologySvg
                  model={model}
                  layout="horizontal"
                  selectedNodeId={selectedNodeId}
                  onSelectNode={handleSelectNode}
                />
              </div>

              <NodeEvidenceDrawer
                node={selectedNode}
                traces={traces}
                stepIndexMap={stepIndexMap}
                onJumpToTraceEvent={onJumpToTraceEvent ? handleJumpFromModal : undefined}
              />
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
