
import { useEffect, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import type { PointerEvent } from 'react';
import {
  RotateCcw, Undo2, Swords, Clock3, ChevronDown, Crown,
  ArrowLeftRight, Play, Bot, Users, Settings2, ArrowLeft,
  SkipBack, SkipForward, ChevronLeft, ChevronRight, Flag,
  X, Trophy, Handshake,
} from 'lucide-react';
import {
  playChessSound,
  preloadChessSounds,
  type ChessSound,
} from './chessSounds';
import OnlineGame from './OnlineGame';
import './App.css';

const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

type GameMode = 'computer' | 'local' | 'online';
type Color = 'w' | 'b';
type Premove = { from: Square; to: Square };
type Arrow = { from: Square; to: Square; color: string };
type PromotionChoice = {
  from: Square;
  to: Square;
  color: Color;
};

const timeControls = [
  { label: '1+0', name: 'Пуля' },
  { label: '3+0', name: 'Блиц' },
  { label: '3+2', name: 'Блиц' },
  { label: '5+0', name: 'Блиц' },
  { label: '10+0', name: 'Рапид' },
  { label: '15+10', name: 'Рапид' },
];

function cloneGame(source: Chess) {
  const copy = new Chess();

  for (const move of source.history({ verbose: true })) {
    copy.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion,
    });
  }

  return copy;
}

function getInitialTime(control: string) {
  return Number(control.split('+')[0]) * 60 * 1000;
}

function getIncrement(control: string) {
  return Number(control.split('+')[1]) * 1000;
}

function formatTime(ms: number) {
  const seconds = Math.ceil(ms / 1000);

  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function getPositionAtPly(source: Chess, ply: number) {
  const position = new Chess();

  source.history({ verbose: true }).slice(0, ply).forEach((move) => {
    position.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion,
    });
  });

  return position;
}

function App() {
  const [game, setGame] = useState(() => new Chess());
  const [selected, setSelected] = useState<Square | null>(null);
  const [legalMoves, setLegalMoves] = useState<Square[]>([]);
  const [premove, setPremove] = useState<Premove | null>(null);
  const [premoveFrom, setPremoveFrom] = useState<Square | null>(null);
  const [arrows, setArrows] = useState<Arrow[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [pendingPromotion, setPendingPromotion] =
    useState<PromotionChoice | null>(null);

  const [gameStarted, setGameStarted] = useState(false);
  const [gameMode, setGameMode] = useState<GameMode>('computer');
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [timeControl, setTimeControl] = useState('10+0');
  const [difficulty, setDifficulty] = useState(5);
  const [engineStatus, setEngineStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [isThinking, setIsThinking] = useState(false);
  const [clocks, setClocks] = useState({
    white: getInitialTime('10+0'),
    black: getInitialTime('10+0'),
  });
  const [viewedPly, setViewedPly] = useState<number | null>(null);
  const [timeoutColor, setTimeoutColor] = useState<Color | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const gameRef = useRef(game);
  const pendingMoveRef = useRef<{ fen: string; version: number } | null>(null);
  const gameVersionRef = useRef(0);
  const clockRef = useRef(clocks);
  const timeoutRef = useRef<Color | null>(null);
  const timeControlRef = useRef(timeControl);
  const difficultyRef = useRef(difficulty);
  const engineReadyRef = useRef(false);
  const premoveRef = useRef<Premove | null>(null);
  const arrowStartRef = useRef<{ square: Square; color: string } | null>(null);
  const requestComputerMoveRef = useRef<(position: Chess) => void>(() => {});

  timeControlRef.current = timeControl;
  difficultyRef.current = difficulty;

  useEffect(() => {
    preloadChessSounds();
  }, []);

  function refreshGame(next: Chess) {
    gameRef.current = next;
    setGame(next);
    setHistory(next.history());
  }

  function clearSelection() {
    setSelected(null);
    setLegalMoves([]);
  }

  function queuePremove(move: Premove) {
    premoveRef.current = move;
    setPremove(move);
    setPremoveFrom(null);
    clearSelection();
  }

  function clearPremove() {
    premoveRef.current = null;
    setPremove(null);
    setPremoveFrom(null);
  }

  function playMoveEffect(
    move: { flags: string },
    next: Chess,
    player: 'move' | 'opponent',
  ) {
    let sound: ChessSound = player;

    if (move.flags.includes('k') || move.flags.includes('q')) {
      sound = 'castle';
    } else if (move.flags.includes('p')) {
      sound = 'promotion';
    } else if (move.flags.includes('c') || move.flags.includes('e')) {
      sound = 'capture';
    }

    if (next.isCheckmate() || next.isDraw()) {
      sound = 'gameEnd';
    } else if (next.isCheck()) {
      sound = 'check';
    }

    playChessSound(sound);
  }

  function resetClocks() {
    const initial = getInitialTime(timeControlRef.current);
    const next = { white: initial, black: initial };

    clockRef.current = next;
    setClocks(next);

    timeoutRef.current = null;
    setTimeoutColor(null);
  }

  function addIncrement(color: Color) {
    const key = color === 'w' ? 'white' : 'black';

    const next = {
      ...clockRef.current,
      [key]: clockRef.current[key] + getIncrement(timeControlRef.current),
    };

    clockRef.current = next;
    setClocks(next);
  }

  function finishTimeout(color: Color) {
    timeoutRef.current = color;
    setTimeoutColor(color);
    setIsThinking(false);
    pendingMoveRef.current = null;
    setPendingPromotion(null);
    clearPremove();
    playChessSound('gameEnd');
  }

  function completePromotion(promotion: 'q' | 'r' | 'b' | 'n') {
    if (!pendingPromotion) return;

    const current = gameRef.current;
    const next = cloneGame(current);

    try {
      const playedMove = next.move({
        from: pendingPromotion.from,
        to: pendingPromotion.to,
        promotion,
      });

      playMoveEffect(playedMove, next, 'move');
      addIncrement(pendingPromotion.color);

      setArrows([]);
      clearSelection();
      clearPremove();
      refreshGame(next);
      setPendingPromotion(null);

      if (
        gameMode === 'computer' &&
        !next.isGameOver() &&
        next.turn() === 'b'
      ) {
        requestComputerMove(next);
      }
    } catch (error) {
      console.error('Ошибка превращения пешки:', error);
      setPendingPromotion(null);
    }
  }

  // Часы
  useEffect(() => {
    if (
      !gameStarted ||
      game.isGameOver() ||
      timeoutColor !== null ||
      pendingPromotion !== null
    ) return;

    const activeColor = game.turn();
    const key = activeColor === 'w' ? 'white' : 'black';

    const interval = window.setInterval(() => {
      const remaining = Math.max(0, clockRef.current[key] - 100);
      const next = { ...clockRef.current, [key]: remaining };

      clockRef.current = next;
      setClocks(next);

      if (remaining === 0) finishTimeout(activeColor);
    }, 100);

    return () => window.clearInterval(interval);
  }, [gameStarted, game, timeoutColor, pendingPromotion]);

  // Клавиатурная навигация
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!gameStarted || pendingPromotion) return;

      const target = event.target as HTMLElement | null;

      if (
        target?.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '')
      ) {
        return;
      }

      const position = viewedPly ?? history.length;

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        clearSelection();
        setViewedPly(Math.max(0, position - 1));
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        clearSelection();
        const next = Math.min(history.length, position + 1);
        setViewedPly(next === history.length ? null : next);
      }

      if (event.key === 'Home') {
        event.preventDefault();
        clearSelection();
        setViewedPly(0);
      }

      if (event.key === 'End') {
        event.preventDefault();
        clearSelection();
        setViewedPly(null);
      }

      if (event.key === 'Escape') {
        clearSelection();
        clearPremove();
        setArrows([]);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameStarted, viewedPly, history.length, pendingPromotion]);

  // Stockfish
  useEffect(() => {
    let active = true;
    let worker: Worker;

    try {
      worker = new Worker('/stockfish/stockfish-19-lite-single.js');
    } catch (error) {
      console.error('Не удалось запустить Stockfish:', error);
      setEngineStatus('error');
      return;
    }

    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent) => {
      if (!active) return;

      const message = String(event.data).trim();

      if (message === 'uciok') {
        worker.postMessage('isready');
        return;
      }

      if (message === 'readyok') {
        engineReadyRef.current = true;
        setEngineStatus('ready');
        return;
      }

      if (!message.startsWith('bestmove')) return;

      const pending = pendingMoveRef.current;
      pendingMoveRef.current = null;

      if (!pending) return;

      const bestMove = message.split(/\s+/)[1];

      if (
        !bestMove ||
        bestMove === '(none)' ||
        pending.version !== gameVersionRef.current ||
        gameRef.current.fen() !== pending.fen ||
        timeoutRef.current !== null ||
        clockRef.current.black <= 0
      ) {
        setIsThinking(false);
        return;
      }

      try {
        const next = cloneGame(gameRef.current);

        const opponentMove = next.move({
          from: bestMove.slice(0, 2) as Square,
          to: bestMove.slice(2, 4) as Square,
          promotion: bestMove[4] || 'q',
        });

        playMoveEffect(opponentMove, next, 'opponent');
        addIncrement('b');

        clearSelection();
        setArrows([]);

        const queued = premoveRef.current;
        clearPremove();

        let promotionPending = false;

        if (queued && !next.isGameOver()) {
          try {
            const queuedPiece = next.get(queued.from);

            if (
              queuedPiece?.type === 'p' &&
              (queued.to[1] === '8' || queued.to[1] === '1')
            ) {
              refreshGame(next);

              setPendingPromotion({
                from: queued.from,
                to: queued.to,
                color: 'w',
              });

              promotionPending = true;
            } else {
              const premoveResult = next.move({
                from: queued.from,
                to: queued.to,
              });

              if (premoveResult) {
                playMoveEffect(premoveResult, next, 'move');
                addIncrement('w');
              }
            }
          } catch {
            // Нелегальный premove отменяется.
          }
        }

        if (!promotionPending) {
          refreshGame(next);
        }

        setIsThinking(false);

        if (
          !promotionPending &&
          !next.isGameOver() &&
          next.turn() === 'b'
        ) {
          requestComputerMoveRef.current(next);
        }
      } catch (error) {
        console.error('Ошибка хода Stockfish:', error);
        setIsThinking(false);
      }
    };

    worker.onerror = (error) => {
      console.error('Ошибка Stockfish:', error);

      if (active) {
        engineReadyRef.current = false;
        setEngineStatus('error');
        setIsThinking(false);
      }
    };

    worker.postMessage('uci');

    return () => {
      active = false;
      engineReadyRef.current = false;
      worker.terminate();

      if (workerRef.current === worker) {
        workerRef.current = null;
      }
    };
  }, []);

  function requestComputerMove(position: Chess) {
    const worker = workerRef.current;

    if (
      !worker ||
      !engineReadyRef.current ||
      timeoutRef.current !== null
    ) {
      return;
    }

    const fen = position.fen();
    const version = gameVersionRef.current;
    const skillLevel = Math.round((difficultyRef.current - 1) * 2);
    const thinkingTime = 500 + difficultyRef.current * 250;

    pendingMoveRef.current = { fen, version };
    setIsThinking(true);

    worker.postMessage(`setoption name Skill Level value ${skillLevel}`);
    worker.postMessage(`position fen ${fen}`);
    worker.postMessage(`go movetime ${thinkingTime}`);
  }

  requestComputerMoveRef.current = requestComputerMove;

  function startGame() {
    if (gameMode === 'computer' && engineStatus !== 'ready') return;

    gameVersionRef.current += 1;
    pendingMoveRef.current = null;

    refreshGame(new Chess());
    clearSelection();
    clearPremove();
    setPendingPromotion(null);
    setArrows([]);
    setFlipped(false);
    setIsThinking(false);
    setViewedPly(null);

    resetClocks();
    setGameStarted(true);

    playChessSound('gameStart');
  }

  function returnToMenu() {
    gameVersionRef.current += 1;
    pendingMoveRef.current = null;

    refreshGame(new Chess());
    clearSelection();
    clearPremove();
    setPendingPromotion(null);
    setArrows([]);
    setFlipped(false);
    setIsThinking(false);
    setViewedPly(null);

    resetClocks();
    setGameStarted(false);
  }

  function resetGame() {
    gameVersionRef.current += 1;
    pendingMoveRef.current = null;

    refreshGame(new Chess());
    clearSelection();
    clearPremove();
    setPendingPromotion(null);
    setArrows([]);
    setFlipped(false);
    setIsThinking(false);
    setViewedPly(null);

    resetClocks();
    playChessSound('gameStart');
  }

  function undoMove() {
    gameVersionRef.current += 1;
    pendingMoveRef.current = null;
    clearPremove();
    setPendingPromotion(null);
    setArrows([]);

    const next = cloneGame(gameRef.current);

    if (next.history().length === 0) return;

    if (gameMode === 'computer') {
      next.undo();

      if (next.history().length > 0) {
        next.undo();
      }
    } else {
      next.undo();
    }

    refreshGame(next);
    clearSelection();
    setIsThinking(false);
    setViewedPly(null);
  }

  function handleSquareClick(square: Square) {
    if (
      viewedPly !== null ||
      timeoutRef.current !== null ||
      pendingPromotion !== null
    ) return;

    const current = gameRef.current;

    if (current.isGameOver()) return;

    const piece = current.get(square);

    if (
      gameMode === 'computer' &&
      isThinking &&
      current.turn() === 'b'
    ) {
      if (premoveFrom) {
        if (premoveFrom === square) {
          setPremoveFrom(null);
          return;
        }

        if (piece?.color === 'w') {
          setPremoveFrom(square);
          return;
        }

        queuePremove({
          from: premoveFrom,
          to: square,
        });

        return;
      }

      if (piece?.color === 'w') {
        clearPremove();
        clearSelection();
        setPremoveFrom(square);
      }

      return;
    }

    if (
      isThinking ||
      (gameMode === 'computer' && current.turn() !== 'w')
    ) {
      return;
    }

    if (selected && legalMoves.includes(square)) {
      const movingPiece = current.get(selected);

      if (
        movingPiece?.type === 'p' &&
        (square[1] === '8' || square[1] === '1')
      ) {
        setPendingPromotion({
          from: selected,
          to: square,
          color: current.turn(),
        });

        return;
      }

      const next = cloneGame(current);

      try {
        const playedMove = next.move({
          from: selected,
          to: square,
        });

        playMoveEffect(playedMove, next, 'move');
        addIncrement(current.turn());
        setArrows([]);
        refreshGame(next);
      } catch {
        return;
      }

      clearSelection();
      clearPremove();

      if (
        gameMode === 'computer' &&
        !next.isGameOver() &&
        next.turn() === 'b'
      ) {
        requestComputerMove(next);
      }

      return;
    }

    if (piece && piece.color === current.turn()) {
      setSelected(square);

      setLegalMoves(
        current.moves({ square, verbose: true }).map((move) => move.to as Square),
      );

      return;
    }

    clearSelection();
  }

  function handleArrowDown(event: PointerEvent, square: Square) {
    if (event.button !== 2) return;

    event.preventDefault();

    let color = '#91c96b';

    if (event.shiftKey) color = '#65a9e8';
    if (event.altKey) color = '#e56b6b';
    if (event.ctrlKey || event.metaKey) color = '#e5c15f';

    arrowStartRef.current = { square, color };
  }

  function handleArrowUp(event: PointerEvent, square: Square) {
    if (event.button !== 2 || !arrowStartRef.current) return;

    event.preventDefault();

    const start = arrowStartRef.current;
    arrowStartRef.current = null;

    if (start.square === square) {
      setArrows((previous) =>
        previous.filter(
          (arrow) => !(arrow.from === square && arrow.to === square),
        ),
      );
      return;
    }

    setArrows((previous) => {
      const exists = previous.some(
        (arrow) => arrow.from === start.square && arrow.to === square,
      );

      if (exists) {
        return previous.filter(
          (arrow) => !(arrow.from === start.square && arrow.to === square),
        );
      }

      return [
        ...previous,
        {
          from: start.square,
          to: square,
          color: start.color,
        },
      ];
    });
  }

  function squareCenter(square: Square) {
    const file = files.indexOf(square[0]);
    const rank = Number(square[1]) - 1;

    const x = flipped
      ? (7 - file + 0.5) * 12.5
      : (file + 0.5) * 12.5;

    const y = flipped
      ? (rank + 0.5) * 12.5
      : (7 - rank + 0.5) * 12.5;

    return { x, y };
  }

  function getResult() {
    if (timeoutColor) {
      return {
        title: 'Время вышло',
        subtitle: timeoutColor === 'w' ? 'Победили чёрные' : 'Победили белые',
        icon: <Flag size={38} />,
      };
    }

    if (game.isCheckmate()) {
      return {
        title: 'Мат!',
        subtitle: game.turn() === 'w' ? 'Победили чёрные' : 'Победили белые',
        icon: <Trophy size={38} />,
      };
    }

    if (game.isStalemate()) {
      return {
        title: 'Пат',
        subtitle: 'Ничья',
        icon: <Handshake size={38} />,
      };
    }

    if (game.isDraw()) {
      return {
        title: 'Ничья',
        subtitle: 'Партия завершилась вничью',
        icon: <Handshake size={38} />,
      };
    }

    return null;
  }

  const result = getResult();
  const turn = game.turn();
  const currentPly = history.length;
  const shownPly = viewedPly ?? currentPly;
  const displayGame = getPositionAtPly(game, shownPly);
  const board = displayGame.board();

  const ranks = flipped
    ? [0, 1, 2, 3, 4, 5, 6, 7]
    : [7, 6, 5, 4, 3, 2, 1, 0];

  const columns = flipped ? [...files].reverse() : files;
  const lastMove = displayGame.history({ verbose: true }).slice(-1)[0];

  function getStatus() {
    if (timeoutColor) return 'Время вышло';

    if (viewedPly !== null) {
      return `Просмотр позиции: ${viewedPly} / ${history.length}`;
    }

    if (game.isCheckmate()) return 'Мат';
    if (game.isDraw()) return 'Ничья';
    if (game.isCheck()) {
      return `${turn === 'w' ? 'Белые' : 'Чёрные'} под шахом`;
    }

    if (engineStatus === 'error' && gameMode === 'computer') {
      return 'Ошибка загрузки Stockfish';
    }

    if (engineStatus === 'loading' && gameMode === 'computer') {
      return 'Загрузка компьютера...';
    }

    if (isThinking) {
      return premove
        ? 'Компьютер думает · premove готов'
        : premoveFrom
          ? 'Выбери клетку назначения'
          : 'Компьютер думает...';
    }

    return gameMode === 'computer'
      ? 'Твой ход'
      : `Ход ${turn === 'w' ? 'белых' : 'чёрных'}`;
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon"><Crown size={23} /></div>
          <span>mate<span className="brand-accent">in</span>x</span>
        </div>

        <nav className="navigation">
          <button className="nav-item active">
            <Swords size={17} />Играть
          </button>

          <button className="nav-item nav-disabled" disabled>
            <Crown size={17} />Обучение
            <span className="nav-soon">СКОРО</span>
          </button>

          <button className="nav-item nav-disabled" disabled>
            <Clock3 size={17} />Задачи
            <span className="nav-soon">СКОРО</span>
          </button>
        </nav>

        <button className="profile-button">
          <div className="profile-avatar">G</div>
          <span>Игрок</span>
          <ChevronDown size={15} />
        </button>
      </header>

      {onlineOpen ? (
        <OnlineGame
          timeControl={timeControl}
          onBack={() => setOnlineOpen(false)}
        />
      ) : !gameStarted ? (
        <main className="start-layout">
          <section className="start-content">
            <div className="start-eyebrow">
              <span className="online-indicator" />
              YOUR CHESS EXPERIENCE
            </div>

            <h1 className="start-title">
              Твоя следующая<br />
              <span>партия начинается.</span>
            </h1>

            <p className="start-description">
              Настрой игру под себя. Выбери соперника, контроль времени
              и проверь свои шахматные навыки.
            </p>

            <div className="settings-card">
              <div className="settings-heading">
                <Settings2 size={19} />
                <strong>Настройки партии</strong>
              </div>

              <div className="settings-block">
                <span className="section-label">РЕЖИМ ИГРЫ</span>

                <div className="mode-grid">
                  <button
                    className={`mode-option ${gameMode === 'computer' ? 'mode-option-active' : ''}`}
                    onClick={() => setGameMode('computer')}
                  >
                    <Bot size={23} />
                    <strong>Против компьютера</strong>
                    <small>Stockfish 19</small>
                  </button>

                  <button
                    className={`mode-option ${gameMode === 'local' ? 'mode-option-active' : ''}`}
                    onClick={() => setGameMode('local')}
                  >
                    <Users size={23} />
                    <strong>Два игрока</strong>
                    <small>За одним устройством</small>
                  </button>

                  <button
                    className={`mode-option ${gameMode === 'online' ? 'mode-option-active' : ''}`}
                    onClick={() => setGameMode('online')}
                  >
                    <Swords size={23} />
                    <strong>По сети</strong>
                    <small>Играй с другом</small>
                  </button>
                </div>
              </div>

              <div className="settings-block">
                <span className="section-label">КОНТРОЛЬ ВРЕМЕНИ</span>

                <div className="time-grid">
                  {timeControls.map((control) => (
                    <button
                      key={control.label}
                      className={`time-option ${timeControl === control.label ? 'time-option-active' : ''}`}
                      onClick={() => setTimeControl(control.label)}
                    >
                      <strong>{control.label}</strong>
                      <small>{control.name}</small>
                    </button>
                  ))}
                </div>
              </div>

              {gameMode === 'computer' && (
                <div className="settings-block">
                  <div className="difficulty-heading">
                    <span className="section-label">СЛОЖНОСТЬ STOCKFISH</span>
                    <strong>{difficulty} / 10</strong>
                  </div>

                  <input
                    className="difficulty-slider"
                    type="range"
                    min="1"
                    max="10"
                    value={difficulty}
                    onChange={(event) => setDifficulty(Number(event.target.value))}
                  />

                  <div className="difficulty-labels">
                    <span>Новичок</span>
                    <span>Сильный</span>
                    <span>Мастер</span>
                  </div>
                </div>
              )}

              <button
                className="start-button"
                onClick={() => {
                  if (gameMode === 'online') {
                    setOnlineOpen(true);
                  } else {
                    startGame();
                  }
                }}
                disabled={gameMode === 'computer' && engineStatus !== 'ready'}
              >
                <Play size={19} fill="currentColor" />
                {gameMode === 'online'
                  ? 'Открыть онлайн'
                  : engineStatus === 'loading' && gameMode === 'computer'
                    ? 'Загрузка Stockfish...'
                    : engineStatus === 'error' && gameMode === 'computer'
                      ? 'Движок не загрузился'
                      : 'Начать партию'}
              </button>

              {gameMode !== 'online' && (
                <div className="engine-note">
                  <span
                    className={`engine-indicator ${engineStatus === 'ready' ? 'engine-ready' : ''}`}
                  />
                  {engineStatus === 'ready'
                    ? 'Stockfish 19 готов к игре'
                    : engineStatus === 'loading'
                      ? 'Подключаем шахматный движок'
                      : 'Проверь файлы Stockfish'}
                </div>
              )}
            </div>
          </section>

          <section className="start-visual">
            <div className="visual-glow" />

            <div className="visual-board">
              {Array.from({ length: 64 }, (_, index) => {
                const row = Math.floor(index / 8);
                const col = index % 8;

                const pieces = [
                  '♜','♞','♝','♛','♚','♝','♞','♜',
                  '♟','♟','♟','♟','♟','♟','♟','♟',
                  '','','','','','','','',
                  '','','','','','','','',
                  '','','','','','','','',
                  '','','','','','','','',
                  '♙','♙','♙','♙','♙','♙','♙','♙',
                  '♖','♘','♗','♕','♔','♗','♘','♖',
                ];

                return (
                  <div
                    key={index}
                    className={`visual-square ${(row + col) % 2 === 0 ? 'visual-light' : 'visual-dark'}`}
                  >
                    {pieces[index] && (
                      <span className={row < 2 ? 'visual-black-piece' : 'visual-white-piece'}>
                        {pieces[index]}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="visual-caption">
              <div className="visual-caption-icon"><Crown size={20} /></div>
              <div>
                <strong>Mate in X</strong>
                <span>Твоя шахматная история начинается здесь.</span>
              </div>
            </div>
          </section>
        </main>
      ) : (
        <main className="main-layout">
          <aside className="left-panel">
            <div className="panel-heading">
              <span className="eyebrow">CHESS PLATFORM</span>
              <h1>Текущая партия</h1>
              <p>Удачи за доской.</p>
            </div>

            <button className="back-menu-button" onClick={returnToMenu}>
              <ArrowLeft size={17} />
              Вернуться в меню
            </button>

            <div className="game-card">
              <div className="card-icon">
                {gameMode === 'computer' ? <Bot size={22} /> : <Users size={22} />}
              </div>

              <div>
                <strong>
                  {gameMode === 'computer' ? 'Против компьютера' : 'Два игрока'}
                </strong>
                <span>
                  {gameMode === 'computer'
                    ? `Stockfish 19 · Уровень ${difficulty}`
                    : 'Локальная партия'}
                </span>
              </div>
            </div>

            <div className="side-section">
              <span className="section-label">КОНТРОЛЬ ВРЕМЕНИ</span>

              <div className="game-card">
                <Clock3 size={21} />
                <div>
                  <strong>{timeControl}</strong>
                  <span>Выбранный контроль</span>
                </div>
              </div>
            </div>

            <div className="side-bottom">
              <div className="online-indicator" />
              <span>Mate in X</span>
              <span className="version">v0.8</span>
            </div>
          </aside>

          <section className="board-section">
            <div className="board-top">
              <div className="player-info">
                <div className="player-avatar black-avatar">♟</div>
                <div>
                  <strong>{gameMode === 'computer' ? 'Stockfish' : 'Игрок 2'}</strong>
                  <span>Чёрные</span>
                </div>
              </div>

              <div className="player-rating">
                {gameMode === 'computer' ? difficulty : '—'}
              </div>

              <div
                className={`clock-box ${turn === 'b' && !timeoutColor ? 'clock-active' : ''} ${timeoutColor === 'b' ? 'clock-expired' : ''}`}
              >
                {formatTime(clocks.black)}
              </div>
            </div>

            <div className="board-wrapper">
              <div className="rank-labels">
                {ranks.map((rank) => <span key={rank}>{rank + 1}</span>)}
              </div>

              <div className="board-and-files">
                <div
                  className="chessboard"
                  onContextMenu={(event) => event.preventDefault()}
                >
                  {ranks.map((rank) =>
                    columns.map((file) => {
                      const square = `${file}${rank + 1}` as Square;
                      const piece = board[7 - rank][files.indexOf(file)];

                      const isLight = (rank + files.indexOf(file)) % 2 === 1;
                      const isSelected = selected === square;
                      const isLegal = legalMoves.includes(square);
                      const isLastMove =
                        lastMove &&
                        (lastMove.from === square || lastMove.to === square);

                      const isPremoveSquare =
                        (premove &&
                          (premove.from === square || premove.to === square)) ||
                        premoveFrom === square;

                      return (
                        <button
                          key={square}
                          className={[
                            'square',
                            isLight ? 'light' : 'dark',
                            isSelected ? 'selected' : '',
                            isLastMove ? 'last-move' : '',
                            isPremoveSquare ? 'premove-square' : '',
                          ].join(' ')}
                          onClick={() => handleSquareClick(square)}
                          onPointerDown={(event) => handleArrowDown(event, square)}
                          onPointerUp={(event) => handleArrowUp(event, square)}
                          aria-label={square}
                        >
                          {piece && (
                            <img
                              className="piece-image"
                              src={`/pieces/cburnett/${piece.color}${piece.type.toUpperCase()}.svg`}
                              alt={`${piece.color === 'w' ? 'Белая' : 'Чёрная'} фигура`}
                              draggable={false}
                            />
                          )}

                          {isLegal && (
                            <span className={piece ? 'legal-move capture' : 'legal-move'} />
                          )}
                        </button>
                      );
                    }),
                  )}

                  <svg
                    className="board-arrows"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                  >
                    <defs>
                      {arrows.map((arrow, index) => (
                        <marker
                          key={index}
                          id={`arrowhead-${index}`}
                          markerWidth="5"
                          markerHeight="5"
                          refX="3.5"
                          refY="2.5"
                          orient="auto"
                          markerUnits="strokeWidth"
                        >
                          <path d="M0,0 L5,2.5 L0,5 Z" fill={arrow.color} />
                        </marker>
                      ))}
                    </defs>

                    {arrows.map((arrow, index) => {
                      const from = squareCenter(arrow.from);
                      const to = squareCenter(arrow.to);

                      return (
                        <line
                          key={`${arrow.from}-${arrow.to}-${index}`}
                          x1={from.x}
                          y1={from.y}
                          x2={to.x}
                          y2={to.y}
                          stroke={arrow.color}
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          markerEnd={`url(#arrowhead-${index})`}
                        />
                      );
                    })}
                  </svg>
                </div>

                <div className="file-labels">
                  {columns.map((file) => <span key={file}>{file}</span>)}
                </div>
              </div>
            </div>

            <div className="board-bottom">
              <div className="player-info">
                <div className="player-avatar white-avatar">♙</div>
                <div>
                  <strong>Игрок 1</strong>
                  <span>Белые</span>
                </div>
              </div>

              <div className="player-rating">—</div>

              <div
                className={`clock-box ${turn === 'w' && !timeoutColor ? 'clock-active' : ''} ${timeoutColor === 'w' ? 'clock-expired' : ''}`}
              >
                {formatTime(clocks.white)}
              </div>
            </div>

            <div className="board-controls">
              <button onClick={undoMove} disabled={history.length === 0}>
                <Undo2 size={18} />
                <span>Отменить</span>
              </button>

              <button
                onClick={() => setViewedPly(0)}
                disabled={shownPly === 0}
                title="К началу"
              >
                <SkipBack size={18} />
              </button>

              <button
                onClick={() => setViewedPly(Math.max(0, shownPly - 1))}
                disabled={shownPly === 0}
                title="Предыдущий ход"
              >
                <ChevronLeft size={18} />
              </button>

              <button
                onClick={() => {
                  const next = Math.min(currentPly, shownPly + 1);
                  setViewedPly(next === currentPly ? null : next);
                }}
                disabled={shownPly === currentPly}
                title="Следующий ход"
              >
                <ChevronRight size={18} />
              </button>

              <button
                onClick={() => setViewedPly(null)}
                disabled={viewedPly === null}
                title="К текущей позиции"
              >
                <SkipForward size={18} />
              </button>

              <button onClick={() => setFlipped(!flipped)}>
                <ArrowLeftRight size={18} />
                <span>Перевернуть</span>
              </button>

              <button onClick={resetGame}>
                <RotateCcw size={18} />
                <span>Новая партия</span>
              </button>

              <button onClick={() => setArrows([])} title="Убрать стрелки">
                <X size={18} />
              </button>
            </div>

            <div className="board-hint">
              Правая кнопка мыши — стрелка · Shift — синяя · Alt — красная
              {isThinking && gameMode === 'computer' && (
                <span> · Выбери фигуру и клетку для premove</span>
              )}
            </div>
          </section>

          <aside className="right-panel">
            <div className="game-info-header">
              <div>
                <span className="eyebrow">ТЕКУЩАЯ ПАРТИЯ</span>
                <h2>Партия №001</h2>
              </div>

              <div className="live-dot" />
            </div>

            <div className="status-card">
              <span className="section-label">СТАТУС</span>
              <strong>{getStatus()}</strong>

              <small>
                {timeoutColor
                  ? 'Время закончилось'
                  : game.isGameOver()
                    ? 'Партия завершена'
                    : viewedPly !== null
                      ? 'Режим просмотра истории'
                      : isThinking
                        ? 'Stockfish рассчитывает ход'
                        : 'Партия продолжается'}
              </small>
            </div>

            <div className="moves-section">
              <div className="moves-heading">
                <span className="section-label">ИСТОРИЯ ХОДОВ</span>
                <span className="move-count">{history.length} полуходов</span>
              </div>

              {viewedPly !== null && (
                <div className="history-view-label">
                  Просмотр позиции {viewedPly} из {history.length}
                </div>
              )}

              <div className="moves-list">
                {history.length === 0 ? (
                  <div className="empty-history">
                    <div className="empty-icon">♟</div>
                    <strong>Пока нет ходов</strong>
                    <span>Сделай первый ход, чтобы начать партию.</span>
                  </div>
                ) : (
                  Array.from(
                    { length: Math.ceil(history.length / 2) },
                    (_, index) => (
                      <div className="move-row" key={index}>
                        <span className="move-number">{index + 1}.</span>

                        <button
                          className={`history-move ${shownPly === index * 2 + 1 ? 'history-move-active' : ''}`}
                          onClick={() => setViewedPly(index * 2 + 1)}
                        >
                          {history[index * 2]}
                        </button>

                        {history[index * 2 + 1] ? (
                          <button
                            className={`history-move ${shownPly === index * 2 + 2 ? 'history-move-active' : ''}`}
                            onClick={() => setViewedPly(index * 2 + 2)}
                          >
                            {history[index * 2 + 1]}
                          </button>
                        ) : (
                          <span>—</span>
                        )}
                      </div>
                    ),
                  )
                )}
              </div>
            </div>

            <div className="right-footer">
              <span>Сделано для любителей шахмат.</span>
              <strong>mate in x.</strong>
            </div>
          </aside>
        </main>
      )}

      {pendingPromotion && (
        <div className="result-overlay" style={{ zIndex: 1000 }}>
          <div className="result-modal" style={{ maxWidth: 380 }}>
            <span className="eyebrow">MATE IN X · ПРЕВРАЩЕНИЕ</span>
            <h2>Выбери фигуру</h2>
            <p>Во что превратить пешку?</p>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: 10,
                marginTop: 24,
              }}
            >
              {([
                ['q', 'Ферзь', '♕'],
                ['r', 'Ладья', '♖'],
                ['b', 'Слон', '♗'],
                ['n', 'Конь', '♘'],
              ] as const).map(([type, name, symbol]) => (
                <button
                  key={type}
                  onClick={() => completePromotion(type)}
                  style={{
                    minWidth: 0,
                    padding: '14px 4px',
                    border: '1px solid #41483b',
                    borderRadius: 10,
                    background: '#292e27',
                    color: '#e8ebe4',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <span style={{ fontSize: 38 }}>{symbol}</span>
                  <strong style={{ fontSize: 12 }}>{name}</strong>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {gameStarted && result && (
        <div className="result-overlay">
          <div className="result-modal">
            <button
              className="result-close"
              onClick={returnToMenu}
              aria-label="Закрыть"
            >
              <X size={20} />
            </button>

            <div className="result-icon">{result.icon}</div>

            <span className="eyebrow">MATE IN X · РЕЗУЛЬТАТ ПАРТИИ</span>

            <h2>{result.title}</h2>
            <p>{result.subtitle}</p>

            <div className="result-details">
              <span>Ходов сыграно</span>
              <strong>{Math.ceil(history.length / 2)}</strong>
            </div>

            <button className="result-primary" onClick={resetGame}>
              <RotateCcw size={18} />
              Новая партия
            </button>

            <button
              className="result-secondary"
              onClick={() => setViewedPly(0)}
            >
              <SkipBack size={18} />
              Посмотреть партию
            </button>

            <button className="result-menu" onClick={returnToMenu}>
              Вернуться в меню
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;






