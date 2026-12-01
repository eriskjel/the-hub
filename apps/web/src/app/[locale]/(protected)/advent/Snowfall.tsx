"use client";

import { useEffect, useRef } from "react";
import styles from "./advent.module.css";

type Flake = { x: number; y: number; r: number; speed: number; drift: number; phase: number };

/** Soft snow on a canvas. No dependencies; pauses when the tab is hidden or motion is reduced. */
export default function Snowfall() {
    const ref = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = ref.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

        let width = 0;
        let height = 0;
        let flakes: Flake[] = [];
        let frame = 0;

        const resize = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            width = window.innerWidth;
            height = window.innerHeight;
            canvas.width = width * dpr;
            canvas.height = height * dpr;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const count = Math.round(Math.min(160, (width * height) / 9000));
            flakes = Array.from({ length: count }, () => ({
                x: Math.random() * width,
                y: Math.random() * height,
                r: 0.6 + Math.random() * 2.2,
                speed: 0.25 + Math.random() * 0.8,
                drift: 0.2 + Math.random() * 0.6,
                phase: Math.random() * Math.PI * 2,
            }));
        };

        const draw = (t: number) => {
            ctx.clearRect(0, 0, width, height);
            for (const f of flakes) {
                f.y += f.speed * (0.6 + f.r / 3);
                f.x += Math.sin(t / 1800 + f.phase) * f.drift * 0.35;
                if (f.y > height + 4) {
                    f.y = -4;
                    f.x = Math.random() * width;
                }
                ctx.globalAlpha = 0.35 + f.r / 4.5;
                ctx.beginPath();
                ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
                ctx.fillStyle = "#fffaf0";
                ctx.fill();
            }
            frame = requestAnimationFrame(draw);
        };

        resize();
        frame = requestAnimationFrame(draw);
        window.addEventListener("resize", resize);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener("resize", resize);
        };
    }, []);

    return <canvas ref={ref} className={styles.snow} aria-hidden />;
}
