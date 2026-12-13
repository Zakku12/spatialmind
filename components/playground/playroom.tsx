"use client";

import Link from "next/link";
import { Droplet, Paintbrush, Plus, Waves } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Brand } from "@/components/brand";
import { PreferenceButtons } from "@/components/preferences";
import { play } from "@/lib/sound";

type Particle = { x: number; y: number; vx: number; vy: number; r: number; tone: number; water: boolean; life: number };
type Lab = { pebbles: Particle[]; drops: Particle[]; width: number; height: number; held: Particle | null; lastSound: number };
const palette = [
  ["#76bcae", "#abd6c9", "#3c776e"],
  ["#b6a1e1", "#dfd0fa", "#7766a4"],
  ["#e3b689", "#f7d6b5", "#a36f4f"],
  ["#82a9cb", "#c7dded", "#537391"],
  ["#cf9ca9", "#f1ccd4", "#985f6a"],
];
const initial = (): Lab => ({ pebbles: [], drops: [], width: 0, height: 0, held: null, lastSound: 0 });

function pebble(x: number, y: number, tone: number): Particle {
  return { x, y, vx: 0, vy: 0, r: 20 + Math.random() * 11, tone, water: false, life: 1 };
}

function settle(lab: Lab, time: number) {
  const ground = lab.height - 30;
  for (const ball of [...lab.pebbles, ...lab.drops]) {
    if (ball === lab.held) continue;
    ball.vy += ball.water ? .24 : .36;
    ball.x += ball.vx;
    ball.y += ball.vy;
    if (ball.x < ball.r || ball.x > lab.width - ball.r) {
      ball.x = Math.max(ball.r, Math.min(lab.width - ball.r, ball.x));
      ball.vx *= -.55;
    }
    if (ball.y + ball.r >= ground) {
      const speed = ball.vy;
      ball.y = ground - ball.r;
      ball.vy = speed > 1.6 ? -speed * (ball.water ? .32 : .46) : 0;
      ball.vx *= ball.water ? .92 : .90;
      if (!ball.water && speed > 3.3 && time - lab.lastSound > 130) {
        lab.lastSound = time;
        play("pebble", Math.min(1.1, speed / 18));
      }
    }
    if (ball.water) ball.life -= .006;
  }

  for (let i = 0; i < lab.pebbles.length; i++) {
    for (let j = i + 1; j < lab.pebbles.length; j++) {
      const a = lab.pebbles[i];
      const b = lab.pebbles[j];
      const ox = b.x - a.x;
      const oy = b.y - a.y;
      const distance = Math.hypot(ox, oy) || .001;
      const overlap = a.r + b.r - distance;
      if (overlap <= 0) continue;
      const nx = distance === .001 ? 1 : ox / distance;
      const ny = oy / distance;
      const weightA = a === lab.held ? 0 : b === lab.held ? 1 : .5;
      const weightB = 1 - weightA;
      a.x -= nx * overlap * weightA;
      a.y -= ny * overlap * weightA;
      b.x += nx * overlap * weightB;
      b.y += ny * overlap * weightB;
      const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (closing > 0) {
        const transfer = closing * 1.42;
        a.vx -= transfer * nx * weightA;
        a.vy -= transfer * ny * weightA;
        b.vx += transfer * nx * weightB;
        b.vy += transfer * ny * weightB;
      }
    }
  }
  lab.drops = lab.drops.filter((ball) => ball.life > 0);
}

function draw(context: CanvasRenderingContext2D, lab: Lab) {
  context.clearRect(0, 0, lab.width, lab.height);
  context.strokeStyle = "#8496ac33";
  context.beginPath();
  context.moveTo(18, lab.height - 26);
  context.lineTo(lab.width - 18, lab.height - 26);
  context.stroke();
  context.save();
  for (const ball of lab.drops) {
    context.globalAlpha = Math.min(1, ball.life) * .78;
    context.fillStyle = "#80d7d2";
    context.beginPath();
    context.ellipse(ball.x, ball.y, ball.r, ball.r + Math.min(5, Math.abs(ball.vy) * .19), 0, 0, 2 * Math.PI);
    context.fill();
  }
  context.restore();
  for (const ball of lab.pebbles) {
    const [color, shine, rim] = palette[ball.tone % palette.length];
    context.fillStyle = rim;
    context.beginPath();
    context.arc(ball.x, ball.y + 2, ball.r, 0, 2 * Math.PI);
    context.fill();
    context.fillStyle = color;
    context.beginPath();
    context.arc(ball.x, ball.y, ball.r - 1, 0, 2 * Math.PI);
    context.fill();
    context.fillStyle = shine;
    context.beginPath();
    context.ellipse(ball.x - ball.r * .23, ball.y - ball.r * .32, ball.r * .37, ball.r * .12, -.42, 0, 2 * Math.PI);
    context.fill();
  }
}

export function Playroom() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const lab = useRef<Lab>(initial());
  const pourUntil = useRef(0);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!canvas.current) return;
    const surface = canvas.current;
    const ctx = surface.getContext("2d");
    if (!ctx) return;
    const scene = lab.current;
    const size = () => {
      const rect = surface.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      if (scene.width && scene.height) {
        for (const ball of [...scene.pebbles, ...scene.drops]) {
          ball.x *= rect.width / scene.width;
          ball.y *= rect.height / scene.height;
        }
      }
      scene.width = rect.width;
      scene.height = rect.height;
      surface.width = Math.round(rect.width * scale);
      surface.height = Math.round(rect.height * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    };
    const observer = new ResizeObserver(size);
    observer.observe(surface);
    size();
    if (!scene.pebbles.length) {
      scene.pebbles = [0, 1, 2, 3].map((index) => {
        const ball = pebble(scene.width * (.33 + index * .115), scene.height - 62, index);
        ball.r = Math.min(ball.r, scene.width * .064);
        return ball;
      });
    }

    let raf = 0;
    let last = performance.now();
    let accumulator = 0;
    const cycle = (time: number) => {
      accumulator += Math.max(0, Math.min(50, time - last));
      last = time;
      while (accumulator >= 1000 / 60) {
        if (time < pourUntil.current && scene.drops.length < 170) {
          for (let i = 0; i < 2; i++) {
            scene.drops.push({
              x: scene.width * .69 + (Math.random() - .5) * 24, y: 35,
              vx: (Math.random() - .5) * 1.4, vy: Math.random() * 3,
              r: 1.9 + Math.random() * 3.5, tone: 0, life: 1, water: true,
            });
          }
        }
        settle(scene, time);
        accumulator -= 1000 / 60;
      }
      draw(ctx, scene);
      raf = requestAnimationFrame(cycle);
    };
    raf = requestAnimationFrame(cycle);
    return () => { observer.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  function drop(x?: number, y?: number) {
    const scene = lab.current;
    if (!scene.width || scene.pebbles.length >= 34) { setNotice("Clear the tray to make room for more pebbles."); return; }
    const ball = pebble(x ?? scene.width * (.29 + Math.random() * .38), y ?? 72, scene.pebbles.length);
    ball.r = Math.min(ball.r, scene.width * .078);
    scene.pebbles.push(ball);
    setNotice("Pebble dropped.");
    play("place");
  }

  function locate(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function grab(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return;
    const { x, y } = locate(event);
    const ball = [...lab.current.pebbles].reverse().find((item) => Math.hypot(item.x - x, item.y - y) <= item.r + 7);
    if (!ball) { drop(x, y); return; }
    lab.current.held = ball;
    lastPointer.current = { x, y };
    event.currentTarget.setPointerCapture(event.pointerId);
    play("pebble", .6);
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const ball = lab.current.held;
    const previous = lastPointer.current;
    if (!ball || !previous) return;
    const { x, y } = locate(event);
    ball.x = Math.max(ball.r, Math.min(lab.current.width - ball.r, x));
    ball.y = Math.max(ball.r, Math.min(lab.current.height - 30 - ball.r, y));
    ball.vx = Math.max(-18, Math.min(18, (x - previous.x) * .32));
    ball.vy = Math.max(-18, Math.min(18, (y - previous.y) * .32));
    lastPointer.current = { x, y };
  }

  function release() {
    lab.current.held = null;
    lastPointer.current = null;
  }

  return <main className="playroom">
    <header className="play-header"><Brand/><div><Link className="secondary-button" href="/">Back to boards</Link><PreferenceButtons/></div></header>
    <section className="play-layout" aria-labelledby="play-title">
      <div className="play-copy">
        <span className="play-icon"><Waves size={26} strokeWidth={1.45}/></span>
        <h1 id="play-title">The playground</h1>
        <p>Drop a pebble, pull it around, or pour a little water. See what happens and listen as it settles.</p>
        <div className="play-actions">
          <button className="primary-button" onClick={() => drop()}><Plus size={17}/> Drop a pebble</button>
          <button className="secondary-button" onClick={() => { pourUntil.current = performance.now() + 1100; play("water"); setNotice("Water poured."); }}><Droplet size={16}/> Pour water</button>
          <button className="text-button" onClick={() => {
            lab.current.pebbles = []; lab.current.drops = []; pourUntil.current = 0; release(); play("undo"); setNotice("Tray cleared.");
          }}><Paintbrush size={15}/> Clear the tray</button>
        </div>
      </div>
      <div className="tray">
        <div className="tray-bar"><Waves size={16}/><span>Pebble tray</span></div>
        <canvas ref={canvas} aria-label="Interactive pebble and water tray" onPointerDown={grab} onPointerMove={move} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}/>
      </div>
    </section>
    <p className="sr-only" role="status">{notice}</p>
  </main>;
}
