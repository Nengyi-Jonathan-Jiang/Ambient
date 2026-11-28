import { COLORS } from "@/css-colors";
import { Canvas, SizedCanvasImageSource } from "@/lib/canvas";
import { Cache } from "@/lib/utils/cache";
import { getObjectId } from "@/lib/utils/hash";
import { clamp } from "@/lib/utils/math";
import { MaximumFinder } from "@/lib/utils/minMax";
import { editArray } from "@/lib/utils/util";
import { MusicPlayer } from "@/logic/musicPlayer";

export function drawAudio (canvas: Canvas, player: MusicPlayer): void {
    canvas.clear();

    drawCenterLine(canvas);

    if (!player.isAudioLoaded) return;

    drawWaveform(canvas, player);
    drawAudioPlayerPosition(canvas, player);
}

function drawCenterLine (canvas: Canvas) {
    canvas.opacity = 1;
    canvas.strokeColor = COLORS.fg_color;
    canvas.strokeWidth = 2;
    canvas.immediateLine(0, canvas.height / 2, canvas.width, canvas.height / 2);
}

function drawWaveform (canvas: Canvas, player: MusicPlayer): void {
    const renderedWaveform = renderedWaveformCache.get(
        player.audio.audioData, canvas.width, canvas.height,
    );

    canvas.drawImage(renderedWaveform, 0, 0);
}

function drawAudioPlayerPosition (canvas: Canvas, player: MusicPlayer) {
    const playFraction = clamp(player.position / player.duration, 0, 1);
    canvas.strokeWidth = 2;
    canvas.immediateLine(
        playFraction * canvas.width, 0,
        playFraction * canvas.width, canvas.height,
    );
}

const renderedWaveformCanvas = new Canvas(document.createElement('canvas'));

const renderedWaveformCache = new Cache.CacheSingle<
    SizedCanvasImageSource,
    [ Float32Array, number, number ]
>(
    (arr, width, height) => {
        const { rms, peak } = calculateVisualization(arr, width);

        renderedWaveformCanvas.width = width;
        renderedWaveformCanvas.height = height;

        renderedWaveformCanvas.clear();
        renderedWaveformCanvas.strokeWidth = 1.2;

        renderedWaveformCanvas.opacity = 0.4;
        renderedWaveformCanvas.strokeColor = COLORS.accent_color;
        drawAudioLayer(peak);

        renderedWaveformCanvas.opacity = 1;
        renderedWaveformCanvas.strokeColor = COLORS.fg_color;
        drawAudioLayer(rms);

        return renderedWaveformCanvas.canvas!;
    },

    (arr, width, height) => `${ getObjectId(arr) }:${ width }:${ height }`,
)

function drawAudioLayer (arr: Readonly<Float32Array>): void {
    const length = arr.length;
    renderedWaveformCanvas.beginNewPath();
    for (let i = 0 ; i < length ; i++) {
        renderedWaveformCanvas.line(
            i + 0.5,
            renderedWaveformCanvas.height * (1 + arr[i] * 0.8) / 2,
            i + 0.5,
            renderedWaveformCanvas.height * (1 - arr[i] * 0.8) / 2,
        );
    }
    renderedWaveformCanvas.stroke();
}

function calculateVisualization (arr: Float32Array, length: number): {
    // Track both rms and peak in each time slice for cooler visualization
    readonly rms: Readonly<Float32Array>;
    readonly peak: Readonly<Float32Array>;
} {
    length = Math.min(arr.length, length);

    const rms = new Float32Array(length);
    const peak = new Float32Array(length);
    // Track the maximum signal value for normalization.
    // Start with 5% of "full volume" to avoid dividing by tiny numbers
    const maxSignal = new MaximumFinder(0.05);

    for (let i = 0 ; i < length ; i++) {
        const arrI_left = i * arr.length / length;
        const arrI_right = (i + 1) * arr.length / length;
        const points: number[] = [];
        for (let i = Math.ceil(arrI_left) ; i < arrI_right ; i++) {
            points.push(Math.max(arr[i]));
        }

        peak[i] = Math.max(...points);
        rms[i] = (
            (points.reduce((a, b) => a + b ** 2, 0) / points.length) ** 0.5
        );

        // Slightly tweak peak so it follows rms a bit more closely (for
        // aesthetic reasons) by tweaking the ratio between peak and rms:
        // R <- f(R) where R is the ratio and f(R) = 1 + tanh(R - 1) which
        // satisfies f(1) = 1; f(R) -> ∞
        peak[i] = (1 + Math.tanh((peak[i] / rms[i]) - 1)) * rms[i];

        maxSignal.accept(peak[i]);
    }

    // Normalize data. In addition, raise to power of 0.8 to slightly reduce
    // difference between soft and loud parts, for aesthetic reasons
    editArray(rms, i => (i / maxSignal.get()) ** 0.8);
    editArray(peak, i => (i / maxSignal.get()) ** 0.8);

    return { rms, peak };
}
