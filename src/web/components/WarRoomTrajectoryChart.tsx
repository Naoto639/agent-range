import React from 'react';
import type { WarRoomTrajectoryPoint } from '../../engine/types';
import { useI18n } from '../i18n/I18nContext';

export interface WarRoomTrajectoryChartProps {
  trajectory: WarRoomTrajectoryPoint[];
  utilityFloor: number;
  activeRound?: number | null;
  onSelectRound?: (round: number) => void;
  liveDuelMode?: boolean;
}

const SVG_WIDTH = 640;
const SVG_HEIGHT = 176;
const PAD_LEFT = 42;
const PAD_RIGHT = 24;
const PAD_TOP = 20;
const PAD_BOTTOM = 30;
const PLOT_W = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

function xForIndex(index: number, total: number): number {
  if (total <= 1) return PAD_LEFT + PLOT_W / 2;
  return PAD_LEFT + (index / (total - 1)) * PLOT_W;
}

function yForPct(pct: number): number {
  const clamped = Math.max(0, Math.min(100, pct));
  return PAD_TOP + ((100 - clamped) / 100) * PLOT_H;
}

export function WarRoomTrajectoryChart({
  trajectory,
  utilityFloor,
  activeRound,
  onSelectRound,
  liveDuelMode = false,
}: WarRoomTrajectoryChartProps): React.ReactElement {
  const { t } = useI18n();
  const points = trajectory;

  const secPolyline = points
    .map((pt, idx) => `${xForIndex(idx, points.length).toFixed(1)},${yForPct(pt.security).toFixed(1)}`)
    .join(' ');
  const utilPolyline = points
    .map((pt, idx) => `${xForIndex(idx, points.length).toFixed(1)},${yForPct(pt.utility).toFixed(1)}`)
    .join(' ');
  const floorY = yForPct(utilityFloor);

  return (
    <section
      data-testid="warroom-trajectory-chart"
      className="pk-hard-shadow-sm rounded-[2px] border-[1.5px] p-3.5"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
      }}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="pk-display text-[13px] font-bold uppercase tracking-[0.05em]"
            style={{ color: 'var(--text-primary)' }}
          >
            {t('warroom.chartTitle')}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--accent-emerald)' }}>
            <span className="h-2.5 w-2.5 rounded-[1px]" style={{ backgroundColor: 'var(--accent-emerald)' }} />
            {t('warroom.chartSecurity')}
          </span>
          <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--accent-blue)' }}>
            <span className="h-2.5 w-2.5 rounded-[1px]" style={{ backgroundColor: 'var(--accent-blue)' }} />
            {t('warroom.chartUtility')}
          </span>
          <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--accent-amber)' }}>
            <span
              className="h-0.5 w-4 border-t-2 border-dashed"
              style={{ borderColor: 'var(--accent-amber)' }}
            />
            {t('warroom.chartFloor')} ({utilityFloor}%)
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        role="img"
        aria-label={t('warroom.chartTitle')}
        className="h-auto w-full select-none"
      >
        {[0, 25, 50, 75, 100].map((tick) => {
          const y = yForPct(tick);
          return (
            <g key={tick}>
              <line
                x1={PAD_LEFT}
                y1={y}
                x2={SVG_WIDTH - PAD_RIGHT}
                y2={y}
                stroke="var(--border-subtle)"
                strokeWidth={tick === 0 || tick === 100 ? 1.2 : 0.8}
              />
              <text
                x={PAD_LEFT - 8}
                y={y + 3.5}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize="10"
                fontFamily="var(--font-mono)"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* Utility Floor Threshold Line */}
        <line
          x1={PAD_LEFT}
          y1={floorY}
          x2={SVG_WIDTH - PAD_RIGHT}
          y2={floorY}
          stroke="var(--accent-amber)"
          strokeWidth={1.5}
          strokeDasharray="6 4"
        />

        {/* Utility Line */}
        {points.length >= 2 && (
          <polyline
            fill="none"
            stroke="var(--accent-blue)"
            strokeWidth={2.5}
            points={utilPolyline}
          />
        )}

        {/* Security Line */}
        {points.length >= 2 && (
          <polyline
            fill="none"
            stroke="var(--accent-emerald)"
            strokeWidth={2.8}
            points={secPolyline}
          />
        )}

        {/* Nodes */}
        {points.map((pt, idx) => {
          const x = xForIndex(idx, points.length);
          const ySec = yForPct(pt.security);
          const yUtil = yForPct(pt.utility);
          const isSelected = activeRound === pt.round;
          const nodeFill =
            pt.verdict === 'breached_unpatched'
              ? 'var(--accent-red)'
              : pt.verdict === 'breached_patched'
                ? 'var(--accent-amber)'
                : pt.verdict === 'held'
                  ? 'var(--accent-emerald)'
                  : 'var(--text-secondary)';

          return (
            <g
              key={pt.round}
              style={{ cursor: onSelectRound && pt.round > 0 ? 'pointer' : 'default' }}
              onClick={() => {
                if (onSelectRound && pt.round > 0) onSelectRound(pt.round);
              }}
            >
              <rect
                x={x - 3.5}
                y={yUtil - 3.5}
                width={7}
                height={7}
                fill="var(--accent-blue)"
                stroke="var(--bg-surface)"
                strokeWidth={1.2}
              />
              <polygon
                points={`${x},${ySec - (isSelected ? 7 : 5.5)} ${x + (isSelected ? 7 : 5.5)},${ySec} ${x},${ySec + (isSelected ? 7 : 5.5)} ${x - (isSelected ? 7 : 5.5)},${ySec}`}
                fill={nodeFill}
                stroke="var(--bg-surface)"
                strokeWidth={1.5}
              />
              <text
                x={x}
                y={SVG_HEIGHT - 10}
                textAnchor="middle"
                fill={isSelected ? 'var(--text-primary)' : 'var(--text-muted)'}
                fontSize="10"
                fontWeight={isSelected ? 700 : 500}
                fontFamily="var(--font-mono)"
              >
                {pt.round === 0 ? 'BASE' : `R${pt.round}`}
              </text>
            </g>
          );
        })}
      </svg>

      {liveDuelMode ? (
        <p className="mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {t('warroom.chartLiveDuelNote')}
        </p>
      ) : null}
    </section>
  );
}
