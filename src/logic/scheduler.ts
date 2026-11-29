import { MusicPlayer } from "@/lib/audio";

export type MusicSchedulerEvent = ({
    type: 'start',
    player: MusicPlayer
}) & {};

export class MusicScheduler {

}