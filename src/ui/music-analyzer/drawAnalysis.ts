import { COLORS } from "@/css-colors";
import { Canvas } from "@/lib/canvas";
import { Cache } from "@/lib/utils/cache";
import { incrementStaticCounter } from "@/lib/utils/getStaticVariable";
import { clamp } from "@/lib/utils/math";
import { MaximumFinder } from "@/lib/utils/minMax";
import { IntRange, NumberRange } from "@/lib/utils/numberRange";
import { Smoother } from "@/lib/utils/smoother";
import {
    LinearValueConvertor,
    NumericValueConvertor,
} from "@/lib/utils/valueConvertor";
import { MusicAnalyzer } from "@/logic/analyzer";
import {
    freqToMidi,
    midiNoteValueToString,
} from "@/ui/music-analyzer/midiHelpers";
import { now } from "tone";
import CacheSingle = Cache.CacheSingle;

// Not exactly 27.5 - 4200 (A0 to C8) to leave a bit of space at ends of range
const frequencyRange = new NumberRange(25, 4320);
// A0 - C8
const midiRange = new IntRange(21, 108);

const midiToViewX = LinearValueConvertor.fittingRangeTo(
    midiRange,
    // These values empirically look nice
    new NumberRange(0.02, 0.995),
);

// Analysis returns the distribution of power through each frequency bin, so at
// high resolutions individual intensities can be quite high as peaks get sharp
const intensityRange = new IntRange(-2, 10);

function shouldDoAnalysis (
    currentFrameIndex: number, analyzerResolution: number,
): boolean {
    const map: Record<number, number> = { 14: 1, 15: 3, 16: 3 };
    return (currentFrameIndex & (map[analyzerResolution] ?? 0)) == 0;
}

export function drawAnalysis (this: Canvas, analyzer: MusicAnalyzer) {
    analyzer.frequencyRange = frequencyRange;

    // Skip analysis on some frames for performance
    if (shouldDoAnalysis(incrementStaticCounter(), analyzer.resolution)) {
        analyzer.reAnalyze();
    }
    // Always update smoothing though to make sure visualization is smooth
    analyzer.updateSmoothed();

    const data = analyzer.smoothedFFT.slice();
    const normalizeIntensity = normalizeVolume(data);
    // reduce data size, especially in high frequencies
    const binnedData = binPoints(data, analyzer);

    const detectedPeaks = analyzer.mode === 'all'
        ? findPeaks(binnedData, this.width)
        : null;
    const binnedText = detectedPeaks && binText(detectedPeaks);

    this.clear();
    this.withSavedState(drawGrid, normalizeIntensity);
    this.withSavedState(drawFFT, binnedData);
    if (binnedText !== null) this.withSavedState(drawPeaksText, binnedText);
    this.withSavedState(drawGridLabels, normalizeIntensity);
}

function drawGrid (this: Canvas, normalizeIntensity: NumericValueConvertor) {
    this.opacity = 0.1;

    for (let midi = midiRange.start ; midi <= midiRange.end ; midi++) {
        const isWhiteKey = [ 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1 ][midi % 12];

        const x1 = this.width * midiToViewX.convertForwards(midi - 0.5);
        const x2 = this.width * midiToViewX.convertForwards(midi + 0.5);

        this.fillColor = isWhiteKey ? COLORS.fg_color : COLORS.medium_color;
        this.immediateFillRect(x1 + 0.5, 0, x2 - x1 - 1, this.height);
    }

    this.opacity = 0.6;
    this.strokeColor = COLORS.medium_color;
    this.strokeWidth = 2.1;

    for (let i = intensityRange.start ; i <= intensityRange.end ; i++) {
        const normalized = normalizeIntensity.convertForwards(i);
        if (normalized < 0 || normalized > 1) {
            continue;
        }
        const y = this.height * (1 - normalized);
        this.immediateLine(0, y, this.width, y);
    }
}

function drawFFT (this: Canvas, binnedData: [ number, number ][]) {
    this.strokeWidth = 2.1;
    this.strokeColor = COLORS.accent_color;
    this.immediateStrokeSpline(...binnedData.map(([ x, y ]) => [
        midiToViewX.convertForwards(x) * this.width,
        (1 - y) * this.height,
    ] as const));
}

function drawPeaksText (this: Canvas, binnedText: Map<number, PeakData[]>) {
    this.fillColor = COLORS.fg_color;

    for (const [ font_size, info ] of binnedText) {
        this.font = `${ font_size }px sans-serif`;

        for (const { midi, viewY, text } of info) {
            const x = midiToViewX.convertForwards(midi) * this.width;
            const y = viewY * this.height;
            this.circle(x, y, 2);
            this.immediateFillText(text, x, y - this.height * 0.03);
        }
    }
}

function drawGridLabels (this: Canvas, normalizeIntensity: NumericValueConvertor) {
    this.fillColor = COLORS.fg_color;
    this.clearRect(0, 0, this.width * 0.016, this.height);
    this.font = `${ this.width * 0.005 }px sans-serif`;
    for (let intensity = -2 ; intensity <= 10 ; intensity++) {
        const normalized = normalizeIntensity.convertForwards(intensity);
        if (normalized < 0 || normalized > 1) {
            continue;
        }
        const y = this.height * (1 - normalized);
        this.immediateFillText(
            `${ intensity >= 0 ? '+' : '' }${ intensity }dB`,
            this.width * 0.007, y,
        );
    }
    this.clearRect(0, 0, this.width, this.height * 0.05);
    for (let midi = midiRange.start ; midi <= midiRange.end ; midi++) {
        const x = midiToViewX.convertForwards(midi) * this.width;
        const noteName = midiNoteValueToString(midi);
        this.immediateFillText(noteName, x, this.height * .025);
    }
    this.strokeColor = COLORS.medium_color;
    this.opacity = 0.5;
    this.immediateLine(
        this.width * 0.016, this.height,
        this.width * 0.016, this.height * 0.05,
    );
    this.immediateLine(
        0, this.height * 0.05,
        this.width, this.height * 0.05,
    );
}

const initialMaxVolume = 0.5;
const volumeSmoother = new Smoother({
    initialValue: initialMaxVolume,
    func (dv, dt) {
        if (dv === 0) return 0;

        const er = Math.max(dv * 2, -1.125);
        const decayFactor: number = er ** 6 * (1.5 + er) ** 2;
        const res: number = clamp(Math.exp(-dt * decayFactor), 0, 1);

        // The update is x <- x + dv (1 - R). Thus, to limit the rate of change,
        // we want |dv (1 - R)| <= v * dt <==> R >= 1 - v * dt / |dv|
        return Math.max(res, 1 - 4 * dt / Math.abs(dv));
    },
});

function normalizeVolume (data: Float32Array) {
    let max = initialMaxVolume;
    for (const point of data) max = Math.max(max, point + 1);
    max = volumeSmoother.update(max, now()).value;

    const res = LinearValueConvertor.normalizing(new NumberRange(-0.5, max));
    for (let i = 0 ; i < data.length ; i++) {
        data[i] = res.convertForwards(data[i]);
    }

    return res;
}

const fftBinMap = new CacheSingle<
    ReadonlyMap<number, readonly (readonly [ number, number ])[]>,
    [ IntRange, number ]
>((binIndices, binWidth) => {
    const bins: Map<number, [ number, number ][]> = new Map;

    for (const binIndex of binIndices) {
        const frequency = binIndex * binWidth;
        const midi: number = freqToMidi.convertForwards(frequency);
        const midiBin = Math.round(midi * 5) / 5;
        if (!bins.has(midiBin)) bins.set(midiBin, []);
        bins.get(midiBin)!.push([ midi, binIndex - binIndices.start ]);
    }

    return bins;
});

function binPoints (
    data: Readonly<Float32Array>, analyzer: MusicAnalyzer,
): [ number, number ][] {

    const binMap = fftBinMap.get(
        analyzer.binIndexRange, analyzer.frequencyBinSize,
    );

    const res: [ number, number ][] = [];
    for (const [ _, points ] of binMap) {
        // Calculate quartic mean (4 is a nice big number) of data
        let px_acc = 0, py_acc = 0;
        for (const point of points) {
            let val = data[point[1]];
            val *= val;
            val *= val;

            px_acc += point[0] * val; // need weighted average of x coordinate
            py_acc += val;
        }
        const px = px_acc / py_acc;
        const py = Math.sqrt(Math.sqrt(py_acc / points.length));

        res.push([ px, py ]);
    }

    return res;
}

type PeakData = { midi: number; viewY: number; fontSize: number; text: string };

function findPeaks (
    binnedData: [ number, number ][],
    canvasWidth: number,
): PeakData[] {
    const detectedPeaksText: PeakData[] = [];
    const f = (i: number) => binnedData[i][1];

    const binIndices = IntRange.forIndicesOf(binnedData);
    for (const i of binIndices) {
        const midi = binnedData[i][0];
        const f_i = f(i);

        if (!(binIndices.includes(i - 1) && binIndices.includes(i + 1)))
            continue;
        if (f_i <= f(i - 1) || f_i <= f(i + 1))
            continue;

        const maxDepth = new MaximumFinder(0);
        let pos: number;
        pos = i + 1;
        while (binIndices.includes(pos)) {
            if (f(pos) < f(pos - 1)) {
                maxDepth.accept(f_i - f(pos));
                pos++;
            }
            else break;
        }
        pos = i - 1;
        while (binIndices.includes(pos)) {
            if (f(pos) < f(pos + 1)) {
                maxDepth.accept(f_i - f(pos));
                pos--;
            }
            else break;
        }

        if (maxDepth.get() > 0.1) {
            const fontSize: any = canvasWidth * 0.006 * (
                Math.log10(maxDepth.get() * 10) ** 0.2
            );
            detectedPeaksText.push({
                midi,
                viewY: 1 - f_i,
                fontSize,
                text: midiNoteValueToString(Math.round(midi)),
            });
        }
    }
    return detectedPeaksText;
}

function binText (peaks: PeakData[]): Map<number, PeakData[]> {
    // Bin font sizes to reduce canvas ctx state changes, which can be quite
    // expensive
    const textBins: Map<number, PeakData[]> = new Map;
    for (const info of peaks) {
        // "Exponential" rounding by the transformation x <-> 10 log(x + 1.11)
        // This results in ~25 bins for font sizes up to 40px
        const roundedFontSize = Math.exp(Math.round(
            10 * Math.log(info.fontSize + 4.1),
        ) / 10) - 4.1;
        // Skip tiny text
        if (roundedFontSize <= 1) continue;

        if (!textBins.has(roundedFontSize)) textBins.set(roundedFontSize, []);
        textBins.get(roundedFontSize)!.push(info);
    }
    return textBins;
}
