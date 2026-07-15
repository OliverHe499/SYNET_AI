import { useEffect, useRef } from 'react';

// 开屏星光：白色星点缓缓晕开（光晕由大收紧）、闪烁并轻轻上飘，营造「星光树林」氛围
export default function StarField() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 0;
    let h = 0;
    type Star = { x: number; y: number; r: number; a: number; tw: number; vy: number; delay: number };
    let stars: Star[] = [];

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      w = rect.width;
      h = rect.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.min(160, Math.round((w * h) / 9000));
      stars = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 1.3 + 0.4,
        a: Math.random() * 0.55 + 0.35,
        tw: Math.random() * Math.PI * 2,
        vy: -(Math.random() * 0.1 + 0.02),
        delay: Math.random() * 0.9, // 错峰晕开
      }));
    };
    build();
    window.addEventListener('resize', build);

    let raf = 0;
    let t0 = 0;
    const easeOut = (x: number) => 1 - Math.pow(1 - Math.min(Math.max(x, 0), 1), 3);

    const draw = (t: number) => {
      if (!t0) t0 = t;
      const elapsed = (t - t0) / 1000;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      for (const s of stars) {
        const bloom = reduce ? 1 : easeOut((elapsed - s.delay) / 1.6);
        if (bloom <= 0) continue;
        const twinkle = 0.55 + 0.45 * Math.sin(t * 0.0014 + s.tw);
        const alpha = s.a * twinkle * bloom;
        if (!reduce) {
          s.y += s.vy;
          if (s.y < -3) s.y = h + 3;
        }
        // 光晕初期大、随 bloom 收紧 —— 「慢慢晕开」
        const glow = s.r * (2.4 + 3.5 * (1 - bloom));
        const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, glow);
        g.addColorStop(0, `rgba(255,255,255,${alpha})`);
        g.addColorStop(0.5, `rgba(228,236,255,${alpha * 0.4})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(s.x, s.y, glow, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', build);
    };
  }, []);

  return <canvas ref={canvasRef} className="lp-stars" aria-hidden="true" />;
}
