import { clamp } from "@/lib/utils/math";
import { Cache } from "@/lib/utils/cache"
import { AsyncTaskWithDefault } from "@/lib/asyncTask";
import CacheSingle = Cache.CacheSingle;

const globalContext: AudioContext = new AudioContext();
const resamplers: Cache<OfflineAudioContext, [ number ]> = new Cache.CacheMultiple(
    n => new OfflineAudioContext({
        numberOfChannels: 1,
        length: 1,
        sampleRate: n
    })
);

export const defaultSampleRate: number = globalContext.sampleRate;

export async function tryStartAudio () {
    await globalContext.resume();
}

export function now () {
    return globalContext.currentTime;
}

export class MusicFile {
    public readonly file: File | null;
    bufferTask: AsyncTaskWithDefault<AudioBuffer>;
    #audioData: Cache<Float32Array, [ AudioBuffer ]>;

    static readonly #defaultAudioBuffer = new AudioBuffer({ length: 1, sampleRate: defaultSampleRate });

    constructor (file: File | null) {
        this.file = file;
        this.bufferTask = this.renewBufferTask(defaultSampleRate);
        this.#audioData = new CacheSingle((buf) => {
            const res = new Float32Array(buf.length);
            for (let c = 0; c < buf.numberOfChannels; c++) {
                const channelDat = buf.getChannelData(c);
                for (let i = 0; i < buf.length; i++) {
                    res[i] += channelDat[i];
                }
            }
            for (let i = 0; i < buf.length; i++) {
                res[i] /= buf.numberOfChannels;
            }
            return res;
        });
    }

    private renewBufferTask (sampleRate: number) {
        return new AsyncTaskWithDefault(async () => {
            return this.file
                ? await resamplers.get(sampleRate).decodeAudioData(await this.file!.arrayBuffer())
                : MusicFile.#defaultAudioBuffer;
        }, MusicFile.#defaultAudioBuffer);
    }

    startLoad () {
        this.bufferTask.start();
    }

    unload () {
        this.#audioData.clear();
        this.bufferTask = this.renewBufferTask(defaultSampleRate);
    }

    get buffer (): AudioBuffer {
        return this.bufferTask.value
    }

    get isLoaded (): boolean {
        return this.bufferTask.isFinished;
    }

    get audioData (): Float32Array {
        return this.#audioData.get(this.bufferTask.value);
    }
}

export class MusicPlayer {
    #playerCache: Cache<AudioBufferSourceNode, [ MusicFile ]>;
    readonly #gain: GainNode;
    #audio: MusicFile;

    get #player () {
        return this.#playerCache.get(this.#audio);
    }

    #resumeTime: number = NaN;
    #resumePosition: number = 0;

    #isPlaying: boolean = false;

    #autoResume: number | null = null;
    static readonly #autoResumeDelay: number = 300;

    public onstop: () => any = () => void 0;
    public onstart: () => any = () => void 0;

    #volume: number = 1;

    #doRepeat: boolean = false;

    private readonly debug: Function = console.log;

    constructor () {
        this.#playerCache = new Cache.CacheSingle(audio => {
            const node = new AudioBufferSourceNode(globalContext);
            node.onended = () => this.#onPlayerEnded();
            node.loop = this.#doRepeat;
            node.connect(this.#gain);

            audio.bufferTask.onFinished(buf => {
                node.buffer = buf;
                node.loopStart = 0;
                node.loopEnd = buf.duration;
            });

            this.debug(`Created new source node for "${ audio.file?.name ?? "[N/A]" }"`);

            return node;
        });

        this.#gain = new GainNode(globalContext);
        this.#gain.connect(globalContext.destination);

        this.#audio = new MusicFile(null);
    }

    #onPlayerEnded () {
        if (!this.#isPlaying) return;
        this.debug('Player stopped naturally');
        this.#player.stop();
        if (this.isFinished) {
            this.#resumePosition = this.duration;
        }

        this.#isPlaying = false;
        this.#resumeTime = NaN;
        this.onstop.call(null);
    }

    get duration () {
        return this.audio.buffer.duration;
    }

    play () {
        if (this.#isPlaying || !this.isAudioLoaded) return;
        if (this.isFinished) this.#resumePosition = 0;

        this.debug('Player started through play()');

        this.debug('Recreating source node');
        this.#playerCache.clear();
        this.#player; // Create the player -- not strictly necessary, but it's nicer for debugging

        this.#isPlaying = true;
        this.#resumeTime = now();

        this.onstart.call(null);

        this.debug('Starting source node');
        this.#player.start(this.#resumeTime, this.#resumePosition);
    }

    pause () {
        this.#cancelAutoResume();
        if (!this.#isPlaying) return;

        this.debug('Player stopped through pause()');

        this.#resumePosition = this.position;
        this.#isPlaying = false;
        this.#resumeTime = NaN;
        this.onstop.call(null);

        this.debug('Stopping source node');
        this.#player.stop();
    }

    #cancelAutoResume () {
        if (this.#autoResume !== null) {
            this.debug('Canceled pending auto-resume');
            clearTimeout(this.#autoResume);
            this.#autoResume = null;
        }
    }

    #scheduleAutoResume (delay: number = MusicPlayer.#autoResumeDelay) {
        this.#cancelAutoResume();
        this.debug(`Scheduled auto-resume with delay ${ Math.round(delay) }ms`);
        const r = this.#autoResume = setTimeout(() => {
            if (!this.isAudioLoaded) {
                if (this.#autoResume === r) {
                    this.#autoResume = null;
                    this.debug('auto-resume failed (audio is not loaded); retrying');
                    this.#scheduleAutoResume(delay * 1.5); // Delay longer and longer in case it takes a while
                }
                return;
            }
            if (!this.isPlaying) {
                this.play();
                this.debug('auto-resume successful');
            } else {
                this.debug('auto-resume did nothing; player is already playing')
            }

            if (this.#autoResume === r) {
                this.#autoResume = null;
            }
        }, delay);
    }

    get #playTimeSinceResumed () {
        if (!this.#isPlaying) return 0;
        return now() - this.#resumeTime;
    }

    get #rawPosition () {
        return this.#resumePosition + this.#playTimeSinceResumed;
    }

    get isFinished () {
        return this.position > this.duration - 0.001;
    }

    set position (time: number) {
        if (time >= this.duration) {
            this.pause(); // At the end; pause and stop immediately
        } else if (this.#isPlaying) {
            this.pause(); // Not at the end and playing; resume later
            this.#scheduleAutoResume();
        } else if (this.#autoResume !== null) {
            this.#scheduleAutoResume(); // Paused but will resume; resume later
        }

        this.#resumePosition = clamp(time, 0, this.duration);
    }

    /**
     * Current time in seconds of the player.
     *
     * This is guaranteed to be between 0 and duration
     */
    get position () {
        if (!this.#isPlaying) return this.#resumePosition;

        return this.#doRepeat
            ? this.#rawPosition % this.duration
            : clamp(this.#rawPosition, 0, this.duration);
    }

    get volume (): number {
        return this.#volume;
    }

    set volume (value: number) {
        this.#volume = value;
        this.#gain.gain.exponentialRampToValueAtTime(Math.max(value, 1e-40), now() + 0.01);
    }

    rewind (resumeDelay ?: number) {
        const needsResume = this.#isPlaying;
        this.pause();
        this.position = 0;
        if (needsResume) this.#scheduleAutoResume(resumeDelay);
    }

    get isPlaying () {
        return this.#isPlaying;
    }

    get audio () {
        return this.#audio;
    }

    set audio (audio: MusicFile) {
        if (audio == this.audio) return;

        this.rewind(50);
        this.#audio = audio;
    }

    get doRepeat (): boolean {
        return this.#doRepeat;
    }

    set doRepeat (value: boolean) {
        // noinspection JSAssignmentUsedAsCondition
        if (this.#doRepeat = value) {
            this.#player.loop = true;
        } else {
            this.#player.loop = false;

            // Fix raw position since it may be out of bounds iff repeat is on
            if (this.#isPlaying) while (this.#rawPosition >= this.duration) {
                this.#resumeTime += this.duration;
            }
        }
    }

    get isAudioLoaded () {
        return this.audio.isLoaded;
    }
}