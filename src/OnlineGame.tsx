
import { useEffect, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import {
  ArrowLeft,
  Copy,
  Crown,
  Loader2,
  RefreshCw,
  Swords,
  Users,
} from 'lucide-react';

import {
  createRoom,
  getRoom,
  joinRoom,
  makeMove,
  subscribeToRoom,
  type OnlineRoom,
  type PlayerColor,
} from './online';

import {
  playChessSound,
  preloadChessSounds,
} from './chessSounds';

import './OnlineGame.css';

type OnlineGameProps = {
  timeControl: string;
  onBack: () => void;
};

const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function getGameFromFen(fen: string) {
  return new Chess(fen);
}

export default function OnlineGame({
  timeControl,
  onBack,
}: OnlineGameProps) {
  const [room, setRoom] = useState<OnlineRoom | null>(null);
  const [playerColor, setPlayerColor] = useState<PlayerColor | null>(null);
  const [game, setGame] = useState(() => new Chess());

  const [nickname, setNickname] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [selected, setSelected] = useState<Square | null>(null);
  const [legalMoves, setLegalMoves] = useState<Square[]>([]);

  const [busy, setBusy] = useState(false);
  const [loadingRoom, setLoadingRoom] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const lastSoundFenRef = useRef('');
  const gameRef = useRef(game);

  useEffect(() => {
    gameRef.current = game;
  }, [game]);

  useEffect(() => {
    preloadChessSounds();
  }, []);

  const board = game.board();
  const history = game.history();

  const isMyTurn =
    Boolean(room) &&
    Boolean(playerColor) &&
    room?.status === 'active' &&
    game.turn() === playerColor;

  const opponentConnected = Boolean(room?.black_player);

  useEffect(() => {
    if (!room?.id || !playerColor) return;

    const unsubscribe = subscribeToRoom(room.id, (updatedRoom) => {
      if (updatedRoom.fen === lastSoundFenRef.current) {
        lastSoundFenRef.current = '';
      } else if (updatedRoom.fen !== gameRef.current.fen()) {
        const updatedGame = getGameFromFen(updatedRoom.fen);
        const moves = updatedGame.history({ verbose: true });
        const lastMove = moves[moves.length - 1];

        if (lastMove) {
          if (lastMove.isPromotion()) {
            playChessSound('promotion');
          } else if (lastMove.isKingsideCastle() || lastMove.isQueensideCastle()) {
            playChessSound('castle');
          } else if (lastMove.isCapture()) {
            playChessSound('capture');
          } else if (updatedGame.isCheck()) {
            playChessSound('check');
          } else {
            playChessSound('opponent');
          }
        }

        if (updatedGame.isGameOver()) {
          playChessSound('gameEnd');
        }
      }

      setRoom(updatedRoom);
      setGame(getGameFromFen(updatedRoom.fen));
      setSelected(null);
      setLegalMoves([]);
    });

    return unsubscribe;
  }, [room?.id, playerColor]);

  useEffect(() => {
    if (!room?.id) return;

    let active = true;

    const refresh = async () => {
      try {
        const updated = await getRoom(room.id);

        if (!active) return;

        setRoom(updated);

        if (updated.fen !== gameRef.current.fen()) {
          setGame(getGameFromFen(updated.fen));
          setSelected(null);
          setLegalMoves([]);
        }
      } catch (err) {
        console.error('Не удалось обновить комнату:', err);
      }
    };

    const interval = window.setInterval(refresh, 5000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [room?.id]);

  async function handleCreateRoom() {
    setBusy(true);
    setError('');

    try {
      const result = await createRoom(timeControl);

      setRoom(result.room);
      setPlayerColor(result.color);
      setGame(getGameFromFen(result.room.fen));
      lastSoundFenRef.current = result.room.fen;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Не удалось создать комнату.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleJoinRoom() {
    setBusy(true);
    setError('');

    try {
      const result = await joinRoom(codeInput);

      setRoom(result.room);
      setPlayerColor(result.color);
      setGame(getGameFromFen(result.room.fen));
      lastSoundFenRef.current = result.room.fen;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Не удалось войти в комнату.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function copyCode() {
    if (!room) return;

    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError('Не получилось скопировать код. Скопируй его вручную.');
    }
  }

  async function handleSquareClick(square: Square) {
    if (!room || !playerColor || !isMyTurn || busy) return;

    const piece = game.get(square);

    if (selected && legalMoves.includes(square)) {
      const next = getGameFromFen(game.fen());

      try {
        next.move({
          from: selected,
          to: square,
          promotion: 'q',
        });
      } catch {
        setSelected(null);
        setLegalMoves([]);
        return;
      }

      const previousFen = game.fen();
      const nextFen = next.fen();

      setBusy(true);
      setSelected(null);
      setLegalMoves([]);
      setGame(next);

      // Не даём Realtime повторно проиграть наш собственный звук.
      lastSoundFenRef.current = nextFen;

      const moves = next.history({ verbose: true });
      const lastMove = moves[moves.length - 1];

      if (lastMove?.isPromotion()) {
        playChessSound('promotion');
      } else if (lastMove?.isKingsideCastle() || lastMove?.isQueensideCastle()) {
        playChessSound('castle');
      } else if (lastMove?.isCapture()) {
        playChessSound('capture');
      } else if (next.isCheck()) {
        playChessSound('check');
      } else {
        playChessSound('move');
      }

      try {
        const updated = await makeMove(
          room.id,
          selected,
          square,
          'q',
        );

        setRoom(updated);
        setGame(getGameFromFen(updated.fen));

        if (updated.status === 'finished') {
          playChessSound('gameEnd');
        }
      } catch (err) {
        lastSoundFenRef.current = previousFen;

        setError(
          err instanceof Error
            ? `Не удалось отправить ход: ${err.message}`
            : 'Не удалось отправить ход.',
        );

        const latest = await getRoom(room.id).catch(() => null);

        if (latest) {
          setRoom(latest);
          setGame(getGameFromFen(latest.fen));
        }
      } finally {
        setBusy(false);
      }

      return;
    }

    if (piece?.color === playerColor) {
      setSelected(square);

      setLegalMoves(
        game.moves({ square, verbose: true })
          .map((move) => move.to as Square),
      );
    } else {
      setSelected(null);
      setLegalMoves([]);
    }
  }

  function leaveRoom() {
    setRoom(null);
    setPlayerColor(null);
    setGame(new Chess());
    setSelected(null);
    setLegalMoves([]);
    setError('');
    setCodeInput('');
    lastSoundFenRef.current = '';
    onBack();
  }

  function renderBoard() {
    const ranks = playerColor === 'b'
      ? [0, 1, 2, 3, 4, 5, 6, 7]
      : [7, 6, 5, 4, 3, 2, 1, 0];

    const columns = playerColor === 'b'
      ? [...files].reverse()
      : files;

    return (
      <div className="online-board-area">
        <div className="online-ranks">
          {ranks.map((rank) => (
            <span key={rank}>{rank + 1}</span>
          ))}
        </div>

        <div className="online-board-column">
          <div className="online-board">
            {ranks.map((rank) =>
              columns.map((file) => {
                const square = `${file}${rank + 1}` as Square;
                const piece = board[7 - rank][files.indexOf(file)];
                const light = (rank + files.indexOf(file)) % 2 === 1;

                const lastMove = game
                  .history({ verbose: true })
                  .slice(-1)
                  .some((move) =>
                    move.from === square || move.to === square
                  );

                return (
                  <button
                    key={square}
                    className={[
                      'online-square',
                      light ? 'online-light' : 'online-dark',
                      selected === square ? 'online-selected' : '',
                      lastMove ? 'online-last-move' : '',
                    ].join(' ')}
                    onClick={() => handleSquareClick(square)}
                    disabled={!isMyTurn || busy}
                    aria-label={square}
                  >
                    {piece && (
                      <img
                        src={`/pieces/cburnett/${piece.color}${piece.type.toUpperCase()}.svg`}
                        alt=""
                        draggable={false}
                      />
                    )}

                    {legalMoves.includes(square) && (
                      <span
                        className={
                          piece
                            ? 'online-legal online-capture'
                            : 'online-legal'
                        }
                      />
                    )}
                  </button>
                );
              }),
            )}
          </div>

          <div className="online-files">
            {columns.map((file) => (
              <span key={file}>{file}</span>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <main className="online-lobby">
        <div className="online-lobby-card">
          <button className="online-back" onClick={onBack}>
            <ArrowLeft size={17} />
            Назад
          </button>

          <div className="online-lobby-icon">
            <Swords size={29} />
          </div>

          <span className="online-eyebrow">
            MATE IN X · MULTIPLAYER
          </span>

          <h1>Игра по сети</h1>

          <p className="online-subtitle">
            Создай комнату или присоединись к другу по коду.
          </p>

          <label className="online-label" htmlFor="online-nickname">
            ТВОЁ ИМЯ
          </label>

          <input
            id="online-nickname"
            className="online-input"
            value={nickname}
            maxLength={18}
            onChange={(event) => setNickname(event.target.value)}
            placeholder="Игрок"
          />

          <button
            className="online-primary"
            onClick={handleCreateRoom}
            disabled={busy}
          >
            {busy
              ? <Loader2 className="online-spin" size={18} />
              : <Users size={18} />}
            Создать комнату
          </button>

          <div className="online-or">
            <span />
            ИЛИ
            <span />
          </div>

          <label className="online-label" htmlFor="online-code">
            КОД КОМНАТЫ
          </label>

          <input
            id="online-code"
            className="online-input online-code-input"
            value={codeInput}
            maxLength={6}
            onChange={(event) =>
              setCodeInput(event.target.value.toUpperCase())
            }
            placeholder="Например, A7K2Q9"
          />

          <button
            className="online-secondary"
            onClick={handleJoinRoom}
            disabled={busy || codeInput.trim().length !== 6}
          >
            {busy
              ? <Loader2 className="online-spin" size={18} />
              : <ArrowLeft size={18} />}
            Войти в комнату
          </button>

          {error && (
            <div className="online-error">{error}</div>
          )}

          <div className="online-lobby-note">
            <RefreshCw size={15} />
            Контроль времени: <strong>{timeControl}</strong>
          </div>
        </div>
      </main>
    );
  }

  const playerLabel = playerColor === 'w' ? 'Белые' : 'Чёрные';
  const opponentLabel = playerColor === 'w' ? 'Чёрные' : 'Белые';

  return (
    <main className="online-game-layout">
      <section className="online-game-main">
        <div className="online-game-header">
          <button className="online-back" onClick={leaveRoom}>
            <ArrowLeft size={17} />
            В меню онлайн
          </button>

          <div className="online-room-code">
            <span>КОМНАТА</span>
            <strong>{room.code}</strong>

            <button onClick={copyCode} title="Скопировать код">
              <Copy size={16} />
              {copied ? 'Скопировано' : 'Копировать'}
            </button>
          </div>
        </div>

        <div className="online-player-strip">
          <div className="online-player">
            <div className="online-player-avatar">♟</div>
            <div>
              <strong>{opponentLabel}</strong>
              <span>
                {opponentConnected
                  ? 'Соперник подключён'
                  : 'Ожидание соперника...'}
              </span>
            </div>
          </div>

          <span className="online-player-color">
            {playerColor === 'w' ? 'Чёрные' : 'Белые'}
          </span>
        </div>

        {renderBoard()}

        <div className="online-player-strip online-bottom-player">
          <div className="online-player">
            <div className="online-player-avatar online-own-avatar">
              ♙
            </div>

            <div>
              <strong>
                {nickname || 'Ты'} · {playerLabel}
              </strong>
              <span>
                Ты играешь за {playerLabel.toLowerCase()}
              </span>
            </div>
          </div>

          <span className="online-player-color">
            {timeControl}
          </span>
        </div>

        {error && (
          <div className="online-error">{error}</div>
        )}
      </section>

      <aside className="online-side-panel">
        <div className="online-side-title">
          <div className="online-side-icon">
            <Crown size={21} />
          </div>

          <div>
            <span className="online-eyebrow">MATE IN X</span>
            <h2>Онлайн-партия</h2>
          </div>
        </div>

        <div className="online-status-card">
          <span className="online-label">СТАТУС</span>

          <strong>
            {room.status === 'waiting'
              ? 'Ожидаем второго игрока'
              : room.status === 'finished'
                ? 'Партия завершена'
                : isMyTurn
                  ? 'Твой ход'
                  : 'Ход соперника'}
          </strong>

          <small>
            {room.status === 'waiting'
              ? 'Отправь другу код комнаты'
              : room.status === 'finished'
                ? room.winner
                  ? `Победили ${room.winner === 'w' ? 'белые' : 'чёрные'}`
                  : 'Ничья'
                : 'Ходы синхронизируются автоматически'}
          </small>
        </div>

        <div className="online-room-details">
          <div>
            <span>Твой цвет</span>
            <strong>{playerLabel}</strong>
          </div>

          <div>
            <span>Контроль</span>
            <strong>{room.time_control}</strong>
          </div>

          <div>
            <span>Сделано ходов</span>
            <strong>{history.length}</strong>
          </div>
        </div>

        <div className="online-history">
          <div className="online-label">ИСТОРИЯ ХОДОВ</div>

          {history.length === 0 ? (
            <p>Партия ещё не началась.</p>
          ) : (
            <div className="online-history-list">
              {Array.from(
                { length: Math.ceil(history.length / 2) },
                (_, index) => (
                  <div
                    className="online-history-row"
                    key={index}
                  >
                    <span>{index + 1}.</span>
                    <strong>{history[index * 2]}</strong>
                    <strong>{history[index * 2 + 1] ?? '—'}</strong>
                  </div>
                ),
              )}
            </div>
          )}
        </div>

        <button
          className="online-refresh"
          onClick={async () => {
            setLoadingRoom(true);

            try {
              const updated = await getRoom(room.id);

              setRoom(updated);
              setGame(getGameFromFen(updated.fen));
              setError('');
            } catch {
              setError('Не удалось обновить партию.');
            } finally {
              setLoadingRoom(false);
            }
          }}
        >
          {loadingRoom
            ? <Loader2 className="online-spin" size={17} />
            : <RefreshCw size={17} />}
          Обновить позицию
        </button>

        <div className="online-side-footer">
          <span className="online-live-dot" />
          Соединение с комнатой
        </div>
      </aside>
    </main>
  );
}
