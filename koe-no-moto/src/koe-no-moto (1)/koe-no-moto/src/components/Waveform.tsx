import { useEffect, useRef, type PointerEvent } from "react";
import type { ClipRange, Sound } from "../types";

export interface WaveformMark extends ClipRange {
  label: string;
  selected: boolean;
}

interface WaveformProps {
  sound: Sound;
  /** 表示する範囲(秒)。省くと全体。 */
  view?: ClipRange;
  marks?: WaveformMark[];
  onTap?: (seconds: number) => void;
  label: string;
  className?: string;
}

const BAR = 2;
const GAP = 2;

export function Waveform({ sound, view, marks = [], onTap, label, className = "" }: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const from = view?.start ?? 0;
  const to = view?.end ?? sound.samples.length / sound.sampleRate;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => drawWaveform(canvas, sound, { start: from, end: to }, marks);
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [sound, from, to, marks]);

  const handleTap = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onTap?.(from + ((event.clientX - box.left) / box.width) * (to - from));
  };

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      className={`waveform ${className}`}
      onPointerUp={onTap && handleTap}
    />
  );
}

function drawWaveform(canvas: HTMLCanvasElement, { samples, sampleRate }: Sound, view: ClipRange, marks: WaveformMark[]) {
  const context = canvas.getContext("2d");
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!context || width === 0) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.scale(ratio, ratio);

  const labelHeight = marks.length > 0 ? 20 : 0;
  const waveHeight = height - labelHeight;
  const toX = (seconds: number) => ((seconds - view.start) / (view.end - view.start)) * width;

  for (const { start, end, selected } of marks) {
    context.fillStyle = selected ? "#dedede" : "#f0f0f0";
    context.fillRect(toX(start), 0, Math.max(2, toX(end) - toX(start)), waveHeight);
  }

  const count = Math.floor(width / (BAR + GAP));
  const step = ((view.end - view.start) * sampleRate) / count;
  const peaks = Array.from({ length: count }, (_, bar) => {
    let peak = 0;
    const first = Math.floor(view.start * sampleRate + bar * step);
    for (let i = first; i < first + step; i++) peak = Math.max(peak, Math.abs(samples[i] ?? 0));
    return peak;
  });
  const highest = Math.max(0.02, ...peaks);
  peaks.forEach((peak, bar) => {
    const x = bar * (BAR + GAP);
    const active = marks.some(({ start, end, selected }) => selected && x >= toX(start) && x <= toX(end));
    const size = Math.max(2, (peak / highest) * waveHeight * 0.86);
    context.fillStyle = active || marks.length === 0 ? "#2b2b2b" : "#a3a3a3";
    context.fillRect(x, (waveHeight - size) / 2, BAR, size);
  });

  context.font = '13px "Hiragino Sans", "Noto Sans JP", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "bottom";
  for (const { start, end, label, selected } of marks) {
    context.fillStyle = selected ? "#2b2b2b" : "#767676";
    context.fillText(label, Math.min(width - 8, Math.max(8, toX((start + end) / 2))), height);
  }
}
