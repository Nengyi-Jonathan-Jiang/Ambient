import PauseIcon from '@/icon/pause.svg?react';
import PlayIcon from '@/icon/play.svg?react';
import RepeatDisabledIcon from '@/icon/repeat-disabled.svg?react';
import RepeatEnabledIcon from '@/icon/repeat-enabled.svg?react';
import RewindIcon from '@/icon/rewind.svg?react';
import {useAnimation} from "@/lib/react-utils/hooks";
import {Select} from "@/lib/react-utils/select";
import {getStaticVariable} from "@/lib/utils/getStaticVariable";
import {magnet} from "@/lib/utils/math";
import {NumberRange} from "@/lib/utils/numberRange";
import {Smoother} from "@/lib/utils/smoother";
import {useManualRerender} from "@/lib/utils/util";
import {NumericValueConvertor, powTransform, ValueConvertor,} from "@/lib/utils/valueConvertor";

import "./controls.css";
import {MusicAnalyzer} from "@/logic/analyzer";
import {AudioFile} from "@/logic/audioFile";
import {MusicPlayer} from "@/logic/musicPlayer";
import {DirUploader, FileUploader} from "@/ui/music-analyzer/uploader";
import {ReactElement, useMemo, useRef, useState} from "react";
import {ToneAudioBuffer} from "tone";

const SUPPORTED_AUDIO_FORMATS: string[] = [
    "mp3", "m4a", "mp4", "wav", "ogg", "webm", "flac",
];

// TODO: cache last used file? See https://emnudge.dev/notes/cache-api/ or
//  https://developer.mozilla.org/en-US/docs/Web/API/File_System_API or
//  https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API
export function Controls({analyzer}: { analyzer: MusicAnalyzer }) {
    const player = analyzer.player;
    const [doRepeat, setDoRepeat] = useState(player.doRepeat);

    const fpsRef = useRef<HTMLSpanElement>(null);

    useAnimation(useMemo(() => (t, dt) => {
        const smoother = getStaticVariable(() => Smoother.exponential({}));
        const fps = 1 / Math.max(dt, 0.0101); // Avoid infinities
        smoother.update(
            // "magnet" the fps towards 30 (drop ever other frame) and
            // 60 (full fps), which are the most common scenarios
            fps + magnet(fps, 30, 4, 2) + magnet(fps, 60, 1.8, 2),
            t, 0.5,
        );

        if (fpsRef.current) {
            const node = fpsRef.current.childNodes[0] as Text;
            const s: string = `${Math.round(smoother.value)}`;
            if (node.nodeValue !== s) {
                node.nodeValue = s;
            }
        }
    }, [analyzer, player]));

    return <div id="playback-controls">
        <DirUploader
            callback={(name) => {
                console.log(`Uploading directory ${name}`);
                return (url, onLoad, name) => {
                    onLoad();
                    console.log(`Got file ${name}`);
                }
            }}
            labelProps={{className: "uploader"}}/>
        <FileUploader
            callback={(url, onLoad, name) => {
                // Need to convert to mono
                let buffer = new ToneAudioBuffer(url, onLoad);
                player.audio = new AudioFile(buffer);
                document.title = `Music Analyzer | ${name}`;
            }}
            fileTypes={SUPPORTED_AUDIO_FORMATS}
            labelProps={{className: "uploader"}}/>

        <button id="rewind-button" onClick={() => {
            player.rewind();
        }}>{<RewindIcon/>}</button>
        <button id="playpause-button" onClick={() => {
            if (player.isPlaying) player.pause();
            else player.play();
        }}>{player.isPlaying ? <PauseIcon/> : <PlayIcon/>}</button>

        <button id="repeat-button" onClick={() => {
            setDoRepeat(player.doRepeat = !player.doRepeat);
        }}>
            {doRepeat ? <RepeatEnabledIcon/> : <RepeatDisabledIcon/>}
        </button>

        <div className="divider"/>
        <label id="current-position-display"
               style={{"--text-width": '1em'} as any}>
            <span>FPS: </span>
            <span ref={fpsRef}>{'?'}</span>
        </label>
        <div className="divider"/>
        <div id="playback-controls-center"/>
        <div className="divider"/>

        <Slider id="volume" name="Volume"
                range={new NumberRange(0, 2)}
                step={0.02}
                value={player.volume}
                setValue={v => player.volume = v}
                convertor={powTransform(2)}
                displayText={value => value.toFixed(2)}
                displayWidth={2.4}/>

        <div className="divider"/>

        <Slider id="smoothing" name="Smoothing"
                range={new NumberRange(0, 1)}
                step={0.02}
                value={analyzer.smoothing}
                setValue={s => analyzer.smoothing = s}
                displayText={s => s.toFixed(2)}
                displayWidth={2.4}/>

        <div className="divider"/>

        <Slider id="spectral-resolution" name="Resolution"
                range={MusicAnalyzer.allowedResolutions}
                step={1}
                value={analyzer.resolution}
                setValue={r => analyzer.resolution = r}
                displayText={r => [
                    "Fastest",
                    "Faster",
                    "Balanced",
                    "Fine",
                    "Finer",
                    "Finest",
                ][r - MusicAnalyzer.allowedResolutions.start]}
                displayWidth={4.5}/>

        <div className="divider"/>

        <label>
            Mode: <AnalyzerModeSelect analyzer={analyzer}/>
        </label>
    </div>;
}


function AnalyzerModeSelect({analyzer}: { analyzer: MusicAnalyzer }) {
    const rerender = useManualRerender();

    return <Select
        className={"select-container"}
        onChange={x => {
            analyzer.mode = x;
            rerender();
        }}
        value={analyzer.mode}
        options={["all", "no-text", "bar"] as const}
    />;
}

/**
 * @param convertor Converts slider values to what gets passed to setValue.
 *                  The backwards conversion is applied to `value`
 */
function Slider({
                    id, name,
                    value, setValue,
                    range, step, convertor,
                    displayText, displayWidth,
                }: {
    id: string, name: string,

    value: number, setValue: (value: number) => void,

    range: NumberRange, step: number,
    convertor?: NumericValueConvertor

    displayText: (value: number) => string, displayWidth: number
}): ReactElement {
    convertor ??= ValueConvertor.identity();

    return <label id={id} className="slider">
        <span>{name}{": "}</span>
        <input type="range"
               min={range.start}
               max={range.end}
               step={step}
               defaultValue={convertor.convertBackwards(value)}
               onInput={({target}) => {
                   const newValue = +(target as HTMLInputElement).value;
                   setValue(convertor!.convertForwards(newValue));
                   ((target as HTMLElement).nextElementSibling as HTMLElement)
                       .textContent = displayText(newValue);
               }}/>
        <span style={{'--text-width': `${displayWidth}em`} as any}>
            {displayText(convertor.convertBackwards(value))}
        </span>
    </label>;
}

export function handlePositionWheel(e: WheelEvent, player: MusicPlayer) {
    if (e.ctrlKey) return;
    const scrollMultiplier = (e.altKey ? 0.05 : 1);
    player.position += e.deltaY / 100 * scrollMultiplier;
    e.preventDefault();
}
