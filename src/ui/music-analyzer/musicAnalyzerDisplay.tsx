"use client";

import { Listener, useListenerOnElement, useListenerOnWindow, } from "@/lib/react-utils/hooks";
import { clamp } from "@/lib/utils/math";
import { useManualRerender } from "@/lib/utils/util";

import "./musicAnalyzer.css";
import { MusicAnalyzer } from "@/logic/analyzer";
import { AnimatedCanvas } from "@/ui/music-analyzer/animatedCanvas";
import { Controls, handlePositionWheel } from "@/ui/music-analyzer/controls";

import { drawAudio } from "@/ui/music-analyzer/drawAudio";
import { useMemo, useRef, useState } from "react";
import { MusicPlayer, tryStartAudio } from "@/lib/audio";

export function App () {
    const [ analyzer ] = useState(() => {
        return new MusicAnalyzer(new MusicPlayer());
    });
    const { player } = analyzer;

    const rerender = useManualRerender();

    player.onstart = player.onstop = () => rerender();

    useListenerOnWindow({
        listenerType: [
            "mousedown", "keypress",
        ], listener: tryStartAudio,
    });

    const canvasRef = useRef<HTMLCanvasElement>(null);

    useListenerOnWindow({
        listenerType: 'keydown', listener: useMemo<Listener<KeyboardEvent>>(
            () => e => {
                if (e.key === ' ' && !e.repeat) {
                    e.preventDefault();
                    if (player.isPlaying) player.pause();
                    else player.play();
                } else if (e.key === 'LeftArrow') {
                    e.preventDefault();
                    player.position -= 5;
                }
            }, [ player ],
        ),
    });

    useListenerOnElement(canvasRef, {
        listenerType: 'wheel', listener: useMemo(
            () => (e: WheelEvent) => handlePositionWheel(e, player), [ player ],
        ),
        passive: false,
    });

    return <div id="music-analyzer">
        <Controls analyzer={ analyzer }/>
        <div id="waveform">
            <AnimatedCanvas onClick={ (e) => {
                const bb = (e.target as HTMLCanvasElement).getBoundingClientRect();
                const clickFraction = (e.clientX - bb.left) / bb.width;
                player.position = clamp(clickFraction, 0, 1) * player.duration;
            } } onMouseMove={ (e) => {
                if (!(e.buttons & 1)) return;
                const bb = (e.target as HTMLCanvasElement).getBoundingClientRect();
                const clickFraction = (e.clientX - bb.left) / bb.width;
                player.position = clamp(clickFraction, 0, 1) * player.duration;
            } } initializer={ canvas => {
                const resizer = () => {
                    canvas.resizeToFitCSS();
                };
                const interval = setInterval(resizer, 1000);
                window.addEventListener("resize", resizer);
                return () => {
                    clearInterval(interval);
                    window.removeEventListener("resize", resizer)
                }
            } } animator={ canvas => {
                drawAudio(canvas, player);
            } } ref={ canvasRef }/>
        </div>
        <span id="music-analyzer-end"/>
    </div>;
}