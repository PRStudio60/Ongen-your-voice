import { useEffect, useRef } from "react";
import { toDecibels } from "../audio/analyze";

const BAR = 2;
const GAP = 3;
/** 棒を1本増やす間隔(ミリ秒)。 */
const INTERVAL = 50;

/** 録音中の音量を、右から左へ流れる棒で見せる。level を省くと静かな線だけを出す。 */
export function LevelMeter({ level }: { level?: () => number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const history: number[] = [];
    let last = 0;
    let frame = 0;

    const draw = (time: number) => {
      if (level) {
        frame = requestAnimationFrame(draw);
        if (time - last < INTERVAL) return;
        last = time;
        // -55dB を無音、-5dB を最大として、小さな声でも動きが見えるようにする
        history.push(Math.min(1, Math.max(0, (toDecibels(level()) + 55) / 50)));
      }
      const { clientWidth: width, clientHeight: height } = canvas;
      const ratio = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.scale(ratio, ratio);
      const count = Math.floor(width / (BAR + GAP));
      if (history.length > count) history.splice(0, history.length - count);
      for (let bar = 0; bar < count; bar++) {
        const value = history[history.length - count + bar];
        const size = Math.max(2, (value ?? 0) * height * 0.9);
        context.fillStyle = value === undefined ? "#d6d6d6" : "#2b2b2b";
        context.fillRect(bar * (BAR + GAP), (height - size) / 2, BAR, size);
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [level]);

  return <canvas ref={canvasRef} className="waveform waveform-large" aria-hidden="true" />;
}
