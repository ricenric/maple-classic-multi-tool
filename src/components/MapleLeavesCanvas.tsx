import { useEffect, useRef } from 'react';

interface MapleLeavesCanvasProps {
  enabled: boolean;
  dark: boolean;
}

interface Leaf {
  x: number;
  y: number;
  size: number;
  speedY: number;
  swayAmp: number;
  swaySpeed: number;
  angle: number;
  spin: number;
  color: string;
  alpha: number;
}

const DARK_COLORS = ['#f97316', '#ea580c', '#fbbf24', '#ef4444', '#fb923c'];
const LIGHT_COLORS = ['#d95a11', '#c2410c', '#b45309', '#dc2626', '#ea580c'];

function drawMapleLeaf(ctx: CanvasRenderingContext2D, size: number) {
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.lineTo(size * 0.28, -size * 0.35);
  ctx.lineTo(size * 0.9, -size * 0.4);
  ctx.lineTo(size * 0.45, size * 0.08);
  ctx.lineTo(size * 0.72, size * 0.55);
  ctx.lineTo(size * 0.16, size * 0.38);
  ctx.lineTo(0, size * 0.85);
  ctx.lineTo(-size * 0.16, size * 0.38);
  ctx.lineTo(-size * 0.72, size * 0.55);
  ctx.lineTo(-size * 0.45, size * 0.08);
  ctx.lineTo(-size * 0.9, -size * 0.4);
  ctx.lineTo(-size * 0.28, -size * 0.35);
  ctx.closePath();
  ctx.fill();
}

export function MapleLeavesCanvas({ enabled, dark }: MapleLeavesCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !enabled) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = dark ? DARK_COLORS : LIGHT_COLORS;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const makeLeaf = (randomY: boolean): Leaf => ({
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -20,
      size: 4 + Math.random() * 6,
      speedY: 0.35 + Math.random() * 0.7,
      swayAmp: 0.4 + Math.random() * 1.1,
      swaySpeed: 0.008 + Math.random() * 0.02,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.015,
      color: palette[Math.floor(Math.random() * palette.length)],
      alpha: dark ? 0.16 + Math.random() * 0.18 : 0.2 + Math.random() * 0.2,
    });

    const leaves: Leaf[] = Array.from({ length: 28 }, () => makeLeaf(true));
    let rafId = 0;

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);

    const tick = () => {
      ctx.clearRect(0, 0, width, height);
      for (const leaf of leaves) {
        leaf.y += leaf.speedY;
        leaf.angle += leaf.spin;
        leaf.x += Math.sin(leaf.y * leaf.swaySpeed) * leaf.swayAmp;

        if (leaf.y > height + 24) {
          Object.assign(leaf, makeLeaf(false));
        }

        ctx.save();
        ctx.translate(leaf.x, leaf.y);
        ctx.rotate(leaf.angle);
        ctx.globalAlpha = leaf.alpha;
        ctx.fillStyle = leaf.color;
        drawMapleLeaf(ctx, leaf.size);
        ctx.restore();
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [enabled, dark]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-0"
    />
  );
}
