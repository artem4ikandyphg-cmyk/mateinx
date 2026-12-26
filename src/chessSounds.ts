
export type ChessSound =
  | 'move'
  | 'opponent'
  | 'capture'
  | 'castle'
  | 'check'
  | 'promotion'
  | 'gameStart'
  | 'gameEnd';

const soundFiles: Record<ChessSound, string> = {
  move: '/sounds/move.wav',
  opponent: '/sounds/opponent.wav',
  capture: '/sounds/capture.wav',
  castle: '/sounds/castle.wav',
  check: '/sounds/check.wav',
  promotion: '/sounds/promotion.wav',
  gameStart: '/sounds/game_start.wav',
  gameEnd: '/sounds/game_end.wav',
};

const audioCache = new Map<ChessSound, HTMLAudioElement>();

let volume = 0.65;
let enabled = true;

export function setChessSoundVolume(value: number) {
  volume = Math.max(0, Math.min(1, value));
}

export function setChessSoundsEnabled(value: boolean) {
  enabled = value;
}

export function preloadChessSounds() {
  Object.entries(soundFiles).forEach(([name, path]) => {
    const audio = new Audio(path);
    audio.preload = 'auto';
    audioCache.set(name as ChessSound, audio);
  });
}

export function playChessSound(type: ChessSound) {
  if (!enabled || volume <= 0) return;

  let audio = audioCache.get(type);

  if (!audio) {
    audio = new Audio(soundFiles[type]);
    audioCache.set(type, audio);
  }

  const playback = audio.cloneNode(true) as HTMLAudioElement;
  playback.volume = volume;
  playback.currentTime = 0;

  void playback.play().catch((error) => {
    console.warn(`Не удалось воспроизвести звук ${type}:`, error);
  });
}
