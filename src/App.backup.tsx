
import { useEffect, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import {
  RotateCcw,
  Undo2,
  Swords,
  Clock3,
  ChevronDown,
  Crown,
  ArrowLeftRight,
} from 'lucide-react';
import './App.css';

const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

type PendingMove = {
  fen: string;
  version: number;
};

function App() {
  const [game, setGame] = useState(() => new Chess());
  const [selected, setSelected] = useState<Square | null>(null);
  const [legalMoves, setLegalMoves] = useState<Square[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [engineStatus, setEngineStatus] = useState<
    'loading' | 'ready' | 'error'
  >('loading');
  const [isThinking, setIsThinking] = useState(false);

  const workerRef = useRef<Worker | null>(null);
  const gameRef = useRef(game);
  const pendingMoveRef = useRef<PendingMove | null>(null);
  const gameVersionRef = useRef(0);

  function refreshGame(nextGame: Chess) {
    gameRef.current = nextGame;
    setGame(nextGame);
    setHistory(nextGame.history());
  }

  // Запускаем Stockfish в отдельном Worker.
  useEffect(() => {
    let active = true;

    const worker = new Worker(
      '/stockfish/stockfish-19-lite-single.js'
    );

    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent) => {
      if (!active) return;

      const message = String(event.data).trim();

      if (message === 'uciok') {
        worker.postMessage('isready');
        return;
      }

      if (message === 'readyok') {
        setEngineStatus('ready');
        return;
      }

      if (message.startsWith('bestmove')) {
        const pending = pendingMoveRef.current;
        pendingMoveRef.current = null;

        if (!pending) return;

        const bestMove = message.split(/\s+/)[1];

        if (
          !bestMove ||
          bestMove === '(none)' ||
          pending.version !== gameVersionRef.current ||
          gameRef.current.fen() !== pending.fen
        ) {
          setIsThinking(false);
          return;
        }

        try {
          const nextGame = new Chess(pending.fen);

          nextGame.move({
            from: bestMove.slice(0, 2) as Square,
            to: bestMove.slice(2, 4) as Square,
            promotion: bestMove[4] || 'q',
          });

          refreshGame(nextGame);
        } catch (error) {
          console.error('Ошибка хода Stockfish:', error);
        }

        setIsThinking(false);
      }
    };

    worker.onerror = (error) => {
      console.error('Ошибка Stockfish:', error);

      if (active) {
        setEngineStatus('error');
        setIsThinking(false);
      }
    };

    worker.postMessage('uci');

    return () => {
      active = false;
      worker.terminate();

      if (workerRef.current === worker) {
        workerRef.current = null;
      }
    };
  }, []);

  function requestComputerMove(position: Chess) {
    const worker = workerRef.current;

    if (!worker || engineStatus !== 'ready') return;

    const fen = position.fen();
    const version = gameVersionRef.current;

    pendingMoveRef.current = { fen, version };
    setIsThinking(true);

    worker.postMessage(`position fen ${fen}`);
    worker.postMessage('go depth 8');
  }

  function resetGame() {
    gameVersionRef.current += 1;
    pendingMoveRef.current = null;

    refreshGame(new Chess());

    setSelected(null);
    setLegalMoves([]);
    setFlipped(false);
    setIsThinking(false);
  }

  function undoMove() {
    gameVersionRef.current += 1;
    pendingMoveRef.current = null;

    const nextGame = new Chess(gameRef.current.fen());
    const moveCount = nextGame.history().length;

    if (moveCount > 0) {
      nextGame.undo();

      // Если компьютер уже ответил, отменяем и его ход.
      if (moveCount >= 2) {
        nextGame.undo();
      }

      refreshGame(nextGame);
    }

    setSelected(null);
    setLegalMoves([]);
    setIsThinking(false);
  }

  function handleSquareClick(square: Square) {
    const currentGame = gameRef.current;

    if (
      currentGame.isGameOver() ||
      isThinking ||
      engineStatus !== 'ready' ||
      currentGame.turn() !== 'w'
    ) {
      return;
    }

    const piece = currentGame.get(square);

    if (selected && legalMoves.includes(square)) {
      const nextGame = new Chess(currentGame.fen());

      try {
        nextGame.move({
          from: selected,
          to: square,
          promotion: 'q',
        });

        refreshGame(nextGame);
      } catch {
        // Недопустимый ход.
      }

      setSelected(null);
      setLegalMoves([]);

      if (!nextGame.isGameOver() && nextGame.turn() === 'b') {
        requestComputerMove(nextGame);
      }

      return;
    }

    if (piece && piece.color === 'w') {
      setSelected(square);

      const moves = currentGame.moves({
        square,
        verbose: true,
      });

      setLegalMoves(moves.map((move) => move.to as Square));
      return;
    }

    setSelected(null);
    setLegalMoves([]);
  }

  function getStatus() {
    if (game.isCheckmate()) {
      return `Мат! Победили ${turn === 'w' ? 'чёрные' : 'белые'}`;
    }

    if (game.isDraw()) return 'Ничья';

    if (game.isCheck()) {
      return `${turn === 'w' ? 'Белые' : 'Чёрные'} под шахом`;
    }

    if (engineStatus === 'error') {
      return 'Ошибка загрузки Stockfish';
    }

    if (engineStatus === 'loading') {
      return 'Загрузка компьютера...';
    }

    if (isThinking) return 'Компьютер думает...';

    return 'Твой ход';
  }

  const board = game.board();
  const turn = game.turn();

  const ranks = flipped
    ? [0, 1, 2, 3, 4, 5, 6, 7]
    : [7, 6, 5, 4, 3, 2, 1, 0];

  const columns = flipped ? [...files].reverse() : files;

  const lastMove = game.history({ verbose: true }).slice(-1)[0];

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Crown size={23} />
          </div>
          <span>
            mate<span className="brand-accent">in</span>x
          </span>
        </div>

        <nav className="navigation">
          <button className="nav-item active">
            <Swords size={17} />
            Играть
          </button>
          <button className="nav-item">
            <Crown size={17} />
            Обучение
          </button>
          <button className="nav-item">
            <Clock3 size={17} />
            Задачи
          </button>
        </nav>

        <button className="profile-button">
          <div className="profile-avatar">G</div>
          <span>Игрок</span>
          <ChevronDown size={15} />
        </button>
      </header>

      <main className="main-layout">
        <aside className="left-panel">
          <div className="panel-heading">
            <span className="eyebrow">CHESS PLATFORM</span>
            <h1>Играть в шахматы</h1>
            <p>Твоя следующая партия начинается здесь.</p>
          </div>

          <div className="game-card">
            <div className="card-icon">
              <Swords size={22} />
            </div>
            <div>
              <strong>Против компьютера</strong>
              <span>Stockfish 19 · Без рейтинга</span>
            </div>
          </div>

          <div className="side-section">
            <span className="section-label">РЕЖИМ ИГРЫ</span>

            <button className="mode-button" disabled>
              <span>♟</span>
              <div>
                <strong>Свободная игра</strong>
                <small>Играй в своём темпе</small>
              </div>
            </button>

            <button className="mode-button selected-mode">
              <span>♜</span>
              <div>
                <strong>Против компьютера</strong>
                <small>
                  {engineStatus === 'ready'
                    ? 'Stockfish готов к игре'
                    : engineStatus === 'loading'
                      ? 'Загрузка движка...'
                      : 'Не удалось загрузить движок'}
                </small>
              </div>
            </button>
          </div>

          <div className="side-bottom">
            <div className="online-indicator" />
            <span>Mate in X</span>
            <span className="version">v0.2</span>
          </div>
        </aside>

        <section className="board-section">
          <div className="board-top">
            <div className="player-info">
              <div className="player-avatar black-avatar">♟</div>
              <div>
                <strong>Stockfish</strong>
                <span>Компьютер · Чёрные</span>
              </div>
            </div>
            <div className="player-rating">19</div>
          </div>

          <div className="board-wrapper">
            <div className="rank-labels">
              {ranks.map((rank) => (
                <span key={rank}>{rank + 1}</span>
              ))}
            </div>

            <div className="board-and-files">
              <div className="chessboard">
                {ranks.map((rank) =>
                  columns.map((file) => {
                    const square = `${file}${rank + 1}` as Square;
                    const piece = board[7 - rank][files.indexOf(file)];

                    const isLight =
                      (rank + files.indexOf(file)) % 2 === 1;

                    const isSelected = selected === square;
                    const isLegal = legalMoves.includes(square);

                    const isLastMove =
                      lastMove &&
                      (lastMove.from === square ||
                        lastMove.to === square);

                    return (
                      <button
                        key={square}
                        className={[
                          'square',
                          isLight ? 'light' : 'dark',
                          isSelected ? 'selected' : '',
                          isLastMove ? 'last-move' : '',
                        ].join(' ')}
                        onClick={() => handleSquareClick(square)}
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
                          <span
                            className={
                              piece
                                ? 'legal-move capture'
                                : 'legal-move'
                            }
                          />
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              <div className="file-labels">
                {columns.map((file) => (
                  <span key={file}>{file}</span>
                ))}
              </div>
            </div>
          </div>

          <div className="board-bottom">
            <div className="player-info">
              <div className="player-avatar white-avatar">♙</div>
              <div>
                <strong>Ты</strong>
                <span>Белые</span>
              </div>
            </div>
            <div className="player-rating">—</div>
          </div>

          <div className="board-controls">
            <button onClick={undoMove}>
              <Undo2 size={18} />
              <span>Отменить</span>
            </button>

            <button onClick={() => setFlipped(!flipped)}>
              <ArrowLeftRight size={18} />
              <span>Перевернуть</span>
            </button>

            <button onClick={resetGame}>
              <RotateCcw size={18} />
              <span>Новая партия</span>
            </button>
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
              {game.isGameOver()
                ? 'Партия завершена'
                : engineStatus === 'loading'
                  ? 'Подключаем шахматный движок'
                  : isThinking
                    ? 'Stockfish рассчитывает лучший ход'
                    : 'Твой ход белыми'}
            </small>
          </div>

          <div className="moves-section">
            <div className="moves-heading">
              <span className="section-label">ИСТОРИЯ ХОДОВ</span>
              <span className="move-count">{history.length} ходов</span>
            </div>

            <div className="moves-list">
              {history.length === 0 ? (
                <div className="empty-history">
                  <div className="empty-icon">♟</div>
                  <strong>Пока нет ходов</strong>
                  <span>
                    Сделай первый ход, чтобы начать партию.
                  </span>
                </div>
              ) : (
                Array.from(
                  { length: Math.ceil(history.length / 2) },
                  (_, index) => (
                    <div className="move-row" key={index}>
                      <span className="move-number">{index + 1}.</span>
                      <span>{history[index * 2]}</span>
                      <span>{history[index * 2 + 1] ?? '—'}</span>
                    </div>
                  )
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
    </div>
  );
}

export default App;


