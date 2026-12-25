import { useEffect, useState } from 'react';

type Props = {
  onDone: () => void;
};

/**
 * AXIS v2.0.0 Startup Intro by dragonFly Systems.
 * Features the official dragonFly Systems logo with subtle cyan-to-gold ambient glow.
 * Auto-advances smoothly after ~2.4s, or immediately on tap.
 */
export function DragonflyIntro({ onDone }: Props) {
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const t1 = window.setTimeout(() => setLeaving(true), 2100);
    const t2 = window.setTimeout(onDone, 2550);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [onDone]);

  const skip = () => {
    if (leaving) return;
    setLeaving(true);
    window.setTimeout(onDone, 280);
  };

  return (
    <div
      className={`df-intro ${leaving ? 'df-leaving' : ''}`}
      role="dialog"
      aria-label="AXIS by dragonFly Systems"
      onClick={skip}
    >
      <style>{CSS}</style>
      <div className="df-glow df-glow-cyan" aria-hidden />
      <div className="df-glow df-glow-gold" aria-hidden />

      <div className="df-card">
        <div className="df-logo-wrap">
          <img src="/dragonfly-logo.jpg" alt="dragonFly Systems" className="df-logo" />
        </div>
        <div className="df-brand">
          <span className="df-axis">A·X·I·S</span>
          <span className="df-sub">Open-Axis · Solo para Android</span>
        </div>
        <div className="df-meta">
          <span>Eduardo Pecchio · v2.0.0</span>
          <small>Toca para entrar</small>
        </div>
      </div>
    </div>
  );
}

const CSS = `
.df-intro{position:fixed;inset:0;z-index:999;display:grid;place-items:center;padding:24px;
  background:radial-gradient(circle at 30% 25%,rgba(14,180,210,.16),transparent 48%),
             radial-gradient(circle at 75% 78%,rgba(220,175,95,.14),transparent 48%),
             #060a10;
  opacity:1;transition:opacity .42s ease,transform .42s ease;cursor:pointer;overflow:hidden}
.df-intro.df-leaving{opacity:0;transform:scale(1.03);pointer-events:none}
.df-glow{position:absolute;border-radius:50%;filter:blur(70px);pointer-events:none;opacity:.45}
.df-glow-cyan{width:260px;height:260px;top:-40px;left:-40px;background:#00b8d4}
.df-glow-gold{width:240px;height:240px;bottom:-30px;right:-30px;background:#d8b26e}
.df-card{position:relative;z-index:1;width:min(360px,90vw);display:flex;flex-direction:column;align-items:center;gap:18px;
  padding:28px 22px 24px;border-radius:30px;
  background:rgba(12,18,28,.82);border:1px solid rgba(110,220,240,.22);
  box-shadow:0 28px 70px rgba(0,0,0,.65);
  animation:df-rise .65s cubic-bezier(.22,1,.36,1) both}
.df-logo-wrap{width:100%;max-width:250px;aspect-ratio:1/1;border-radius:24px;overflow:hidden;
  background:#fff;box-shadow:0 12px 34px rgba(0,184,212,.22),0 4px 14px rgba(0,0,0,.35);
  animation:df-float 2.4s ease-in-out infinite alternate}
.df-logo{width:100%;height:100%;object-fit:cover;display:block}
.df-brand{display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center}
.df-axis{font:600 24px/1 "Geist Variable",system-ui,sans-serif;letter-spacing:.34em;color:#f4fbff}
.df-sub{font:500 12px/1.3 "Geist Variable",system-ui,sans-serif;letter-spacing:.08em;color:#7de2f0;text-transform:uppercase}
.df-meta{display:flex;flex-direction:column;align-items:center;gap:4px;color:#9eb3c4;font-size:12px}
.df-meta small{font-size:11px;color:#6f8699;letter-spacing:.05em}
@keyframes df-rise{from{opacity:0;transform:translateY(18px) scale(.97)}to{opacity:1;transform:none}}
@keyframes df-float{from{transform:translateY(0)}to{transform:translateY(-4px)}}
`;
