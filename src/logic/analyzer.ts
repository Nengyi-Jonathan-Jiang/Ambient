import { MusicPlayer } from "@/lib/audio";

export class MusicAnalyzer {
    readonly #player: MusicPlayer;

    constructor (player: MusicPlayer) {
        this.#player = player;
    }

    get player () {
        return this.#player;
    }
}