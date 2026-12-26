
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
  Handshake,
  Flag,
  Check,
  X,
} from 'lucide-react';

import {
  createRoom,
  getRoom,
  joinRoom,
  makeMove,
  offerDraw,
  respondToDraw,
  resignRoom,
  subscribeToRoom,
  type OnlineRoom,
  type PlayerColor,
  type PromotionPiece,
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

type PendingPromotion = {
  from: Square;
  to: Square;
  color: PlayerColor;
};

const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

const promotionPieces: {
  type: PromotionPiece;
  label: string;
}[] = [
  { type: 'q', label: 'Ферзь' },
  { type: 'r', label: 'Ладья' },
  { type: 'b', label: 'Слон' },
  { type: 'n', label: 'Конь' },
];

function getGameFromFen(fen: string) {
  return new Chess(fen);
}

function getMoveSound(game: Chess) {
  if (game.isCheckmate() || game.isCheck()) return 'check';
  if (game.isDraw()) return 'gameEnd';
  return 'move';
}

function getResultText(room: OnlineRoom, playerColor: PlayerColor) {
  if (room.end_reason === 'draw_agreed') {
    return 'Ничья по соглашению';
  }

  if (room.end_reason === 'draw') {
    return 'Ничья';
  }

  if (room.end_reason === 'checkmate') {
    return room.winner === playerColor
      ? 'Мат! Ты победил!'
      : 'Мат. Победил соперник';
  }

  if (room.end_reason === 'resignation') {
    return room.winner === playerColor
      ? 'Соперник сдался. Ты победил!'
      : 'Ты сдался';
  }

  if (room.winner) {
    return room.winner === playerColor
      ? 'Ты победил!'
      : 'Победил соперник';
  }

  return 'Партия завершена';
}

export default function OnlineGame({
  timeControl,
  onBack,
}: OnlineGameProps) {
  const [room, setRoom] = useState<OnlineRoom | null>(null);
  const [playerColor, setPlayerColor] =
    useState<PlayerColor | null>(null);

  const [game, setGame] = useState(() => new Chess());

  const [nickname, setNickname] = useState('');
  const [codeInput, setCodeInput] = useState('');

  const [selected, setSelected] = useState<Square | null>(null);
  const [legalMoves, setLegalMoves] = useState<Square[]>([]);
  const [pendingPromotion, setPendingPromotion] =
    useState<PendingPromotion | null>(null);

  const [busy, setBusy] = useState(false);
  const [loadingRoom, setLoadingRoom] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const gameRef = useRef(game);
  const roomRef = useRef(room);

  useEffect(() => {
    gameRef.current = game;
  }, [game]);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    preloadChessSounds();
  }, []);

  const board = game.board();
  const history = room?.moves ?? [];

  const isMyTurn =
    Boolean(room) &&
    Boolean(playerColor) &&
    room?.status === 'active' &&
    game.turn() === playerColor;

  const opponentConnected = Boolean(room?.black_player);

  const drawOfferByOpponent =
    Boolean(
      room?.draw_offer_by &&
      room.draw_offer_by !==
        (playerColor === 'w'
          ? room.white_player
          : room.black_player),
    );

  const drawOfferByMe =
    Boolean(
      room?.draw_offer_by &&
      room.draw_offer_by ===
        (playerColor === 'w'
          ? room.white_player
          : room.black_player),
    );

  useEffect(() => {
    if (!room?.id || !playerColor) return;

    const unsubscribe = subscribeToRoom(
      room.id,
      (updatedRoom) => {
        const previousRoom = roomRef.current;

        if (
          previousRoom?.fen !== updatedRoom.fen &&
          updatedRoom.fen
        ) {
          const updatedGame = getGameFromFen(updatedRoom.fen);
          playChessSound(getMoveSound(updatedGame));
        }

        if (
          previousRoom?.status !== 'finished' &&
          updatedRoom.status === 'finished'
        ) {
          playChessSound('gameEnd');
        }

        setRoom(updatedRoom);
        setGame(getGameFromFen(updatedRoom.fen));
        setSelected(null);
        setLegalMoves([]);
        setPendingPromotion(null);
      },
    );

    return unsubscribe;
  }, [room?.id, playerColor]);

  useEffect(() => {
    if (!room?.id) return;

    let active = true;

    const refresh = async () => {
      try {
        const updated = await getRoom(room.id);

        if (!active) return;

        const previousRoom = roomRef.current;

        if (previousRoom?.fen !== updated.fen) {
          const updatedGame = getGameFromFen(updated.fen);
          playChessSound(getMoveSound(updatedGame));

          if (
            previousRoom?.status !== 'finished' &&
            updated.status === 'finished'
          ) {
            playChessSound('gameEnd');
          }

          setGame(updatedGame);
          setSelected(null);
          setLegalMoves([]);
          setPendingPromotion(null);
        }

        setRoom(updated);
      } catch (err) {
        console.error('Не удалось обновить комнату:', err);
      }
    };

    const interval = window.setInterval(refresh, 3000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [room?.id]);

  async function handleCreateRoom() {
    if (busy) return;

    setBusy(true);
    setError('');

    try {
      const result = await createRoom(
        timeControl,
        nickname || 'Игрок',
      );

      setRoom(result.room);
      setPlayerColor(result.color);
      setGame(getGameFromFen(result.room.fen));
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
    if (busy) return;

    setBusy(true);
    setError('');

    try {
      const result = await joinRoom(
        codeInput,
        nickname || 'Игрок',
      );

      setRoom(result.room);
      setPlayerColor(result.color);
      setGame(getGameFromFen(result.room.fen));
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

      window.setTimeout(() => {
        setCopied(false);
      }, 1600);
    } catch {
      setError(
        'Не получилось скопировать код. Скопируй его вручную.',
      );
    }
  }

  async function sendMove(
    from: Square,
    to: Square,
    promotion: PromotionPiece = 'q',
  ) {
    if (!room || !playerColor || busy) return;

    const previousFen = game.fen();
    const next = getGameFromFen(previousFen);

    try {
      next.move({
        from,
        to,
        promotion,
      });
    } catch {
      setSelected(null);
      setLegalMoves([]);
      setPendingPromotion(null);
      return;
    }

    setBusy(true);
    setSelected(null);
    setLegalMoves([]);
    setPendingPromotion(null);
    setGame(next);
    playChessSound(getMoveSound(next));

    try {
      const updated = await makeMove(
        room.id,
        from,
        to,
        promotion,
      );

      setRoom(updated);
      setGame(getGameFromFen(updated.fen));

      if (updated.status === 'finished') {
        playChessSound('gameEnd');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `Не удалось отправить ход: ${err.message}`
          : 'Не удалось отправить ход.',
      );

      const latest = await getRoom(room.id).catch(() => null);

      if (latest) {
        setRoom(latest);
        setGame(getGameFromFen(latest.fen));
      } else {
        setGame(getGameFromFen(previousFen));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSquareClick(square: Square) {
    if (
      !room ||
      !playerColor ||
      !isMyTurn ||
      busy ||
      pendingPromotion
    ) {
      return;
    }

    const piece = game.get(square);

    if (selected && legalMoves.includes(square)) {
      const movingPiece = game.get(selected);

      const isPromotion =
        movingPiece?.type === 'p' &&
        (
          (movingPiece.color === 'w' && square[1] === '8') ||
          (movingPiece.color === 'b' && square[1] === '1')
        );

      if (isPromotion) {
        setPendingPromotion({
          from: selected,
          to: square,
          color: playerColor,
        });
        return;
      }

      await sendMove(selected, square);
      return;
    }

    if (piece?.color === playerColor) {
      setSelected(square);

      setLegalMoves(
        game
          .moves({ square, verbose: true })
          .map((move) => move.to as Square),
      );
    } else {
      setSelected(null);
      setLegalMoves([]);
    }
  }

  async function handlePromotion(piece: PromotionPiece) {
    if (!pendingPromotion || busy) return;

    await sendMove(
      pendingPromotion.from,
      pendingPromotion.to,
      piece,
    );
  }

  async function handleOfferDraw() {
    if (!room || busy || room.status !== 'active') return;

    setBusy(true);
    setError('');

    try {
      const updated = await offerDraw(room.id);
      setRoom(updated);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Не удалось предложить ничью.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRespondToDraw(accept: boolean) {
    if (!room || busy) return;

    setBusy(true);
    setError('');

    try {
      const updated = await respondToDraw(room.id, accept);
      setRoom(updated);

      if (updated.status === 'finished') {
        playChessSound('gameEnd');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Не удалось ответить на предложение.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleResign() {
    if (!room || busy || room.status !== 'active') return;

    const confirmed = window.confirm(
      'Ты действительно хочешь сдаться? Победа будет засчитана сопернику.',
    );

    if (!confirmed) return;

    setBusy(true);
    setError('');

    try {
      const updated = await resignRoom(room.id);
      setRoom(updated);
      playChessSound('gameEnd');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Не удалось завершить партию.',
      );
    } finally {
      setBusy(false);
    }
  }

  function leaveRoom() {
    setRoom(null);
    setPlayerColor(null);
    setGame(new Chess());

    setSelected(null);
    setLegalMoves([]);
    setPendingPromotion(null);

    setError('');
    setCodeInput('');

    onBack();
  }

  function renderBoard() {
    const ranks =
      playerColor === 'b'
        ? [0, 1, 2, 3, 4, 5, 6, 7]
        : [7, 6, 5, 4, 3, 2, 1, 0];

    const columns =
      playerColor === 'b'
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
                const square =
                  `${file}${rank + 1}` as Square;

                const piece =
                  board[7 - rank][files.indexOf(file)];

                const light =
                  (rank + files.indexOf(file)) % 2 === 1;

                return (
                  <button
                    key={square}
                    className={[
                      'online-square',
                      light ? 'online-light' : 'online-dark',
                      selected === square
                        ? 'online-selected'
                        : '',
                    ].join(' ')}
                    onClick={() => handleSquareClick(square)}
                    disabled={!isMyTurn || busy || Boolean(pendingPromotion)}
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
          <button
            className="online-back"
            onClick={onBack}
          >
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

          <label
            className="online-label"
            htmlFor="online-nickname"
          >
            ТВОЁ ИМЯ
          </label>

          <input
            id="online-nickname"
            className="online-input"
            value={nickname}
            maxLength={18}
            onChange={(event) =>
              setNickname(event.target.value)
            }
            placeholder="Игрок"
          />

          <button
            className="online-primary"
            onClick={handleCreateRoom}
            disabled={busy}
          >
            {busy ? (
              <Loader2 className="online-spin" size={18} />
            ) : (
              <Users size={18} />
            )}
            Создать комнату
          </button>

          <div className="online-or">
            <span />
            ИЛИ
            <span />
          </div>

          <label
            className="online-label"
            htmlFor="online-code"
          >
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
            {busy ? (
              <Loader2 className="online-spin" size={18} />
            ) : (
              <ArrowLeft size={18} />
            )}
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

  const playerLabel =
    playerColor === 'w' ? 'Белые' : 'Чёрные';

  const opponentLabel =
    playerColor === 'w' ? 'Чёрные' : 'Белые';

  const ownNickname =
    playerColor === 'w'
      ? room.white_nickname
      : room.black_nickname;

  const opponentNickname =
    playerColor === 'w'
      ? room.black_nickname
      : room.white_nickname;

  return (
    <main className="online-game-layout">
      <section className="online-game-main">
        <div className="online-game-header">
          <button
            className="online-back"
            onClick={leaveRoom}
          >
            <ArrowLeft size={17} />
            В меню онлайн
          </button>

          <div className="online-room-code">
            <span>КОМНАТА</span>
            <strong>{room.code}</strong>

            <button
              onClick={copyCode}
              title="Скопировать код"
            >
              <Copy size={16} />
              {copied ? 'Скопировано' : 'Копировать'}
            </button>
          </div>
        </div>

        <div className="online-player-strip">
          <div className="online-player">
            <div className="online-player-avatar">♟</div>

            <div>
              <strong>
                {opponentNickname || opponentLabel} · {opponentLabel}
              </strong>
              <span>
                {opponentConnected
                  ? 'Соперник подключён'
                  : 'Ожидание соперника...'}
              </span>
            </div>
          </div>

          <span className="online-player-color">
            {opponentLabel}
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
                {ownNickname || 'Ты'} · {playerLabel}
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
            <span className="online-eyebrow">
              MATE IN X
            </span>
            <h2>Онлайн-партия</h2>
          </div>
        </div>

        <div className="online-status-card">
          <span className="online-label">СТАТУС</span>

          <strong>
            {room.status === 'waiting'
              ? 'Ожидаем второго игрока'
              : room.status === 'finished'
                ? getResultText(room, playerColor!)
                : isMyTurn
                  ? 'Твой ход'
                  : 'Ход соперника'}
          </strong>

          <small>
            {room.status === 'waiting'
              ? 'Отправь другу код комнаты'
              : room.status === 'finished'
                ? 'Партия окончена'
                : 'Ходы синхронизируются автоматически'}
          </small>
        </div>

        {room.status === 'active' && opponentConnected && (
          <div className="online-actions" style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            marginTop: 14,
          }}>
            {drawOfferByOpponent ? (
              <div style={{
                padding: 12,
                borderRadius: 10,
                background: 'rgba(255,255,255,0.06)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}>
                <strong>Соперник предлагает ничью</strong>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="online-primary"
                    style={{ flex: 1, justifyContent: 'center' }}
                    onClick={() => handleRespondToDraw(true)}
                    disabled={busy}
                  >
                    <Check size={16} />
                    Принять
                  </button>

                  <button
                    className="online-secondary"
                    style={{ flex: 1, justifyContent: 'center' }}
                    onClick={() => handleRespondToDraw(false)}
                    disabled={busy}
                  >
                    <X size={16} />
                    Отклонить
                  </button>
                </div>
              </div>
            ) : drawOfferByMe ? (
              <div style={{
                padding: 12,
                borderRadius: 10,
                background: 'rgba(255,255,255,0.06)',
              }}>
                <strong>Предложение ничьей отправлено</strong>
                <small style={{ display: 'block', marginTop: 5 }}>
                  Ожидаем ответ соперника
                </small>
              </div>
            ) : (
              <button
                className="online-secondary"
                onClick={handleOfferDraw}
                disabled={busy}
              >
                <Handshake size={17} />
                Предложить ничью
              </button>
            )}

            <button
              className="online-secondary"
              onClick={handleResign}
              disabled={busy}
            >
              <Flag size={17} />
              Сдаться
            </button>
          </div>
        )}

        {pendingPromotion && (
          <div style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(0,0,0,0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}>
            <div style={{
              width: 'min(360px, 100%)',
              padding: 24,
              borderRadius: 16,
              background: '#20231f',
              color: '#e8ebe4',
              boxShadow: '0 20px 70px rgba(0,0,0,0.45)',
            }}>
              <h3 style={{ marginBottom: 8 }}>
                Превращение пешки
              </h3>

              <p style={{
                opacity: 0.7,
                marginBottom: 18,
                fontSize: 14,
              }}>
                Выбери фигуру, в которую превратится пешка.
              </p>

              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: 10,
              }}>
                {promotionPieces.map((piece) => (
                  <button
                    key={piece.type}
                    onClick={() => handlePromotion(piece.type)}
                    disabled={busy}
                    style={{
                      padding: 14,
                      borderRadius: 10,
                      border: '1px solid rgba(255,255,255,0.12)',
                      background: '#30352e',
                      color: '#e8ebe4',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      fontSize: 15,
                    }}
                  >
                    <img
                      src={`/pieces/cburnett/${pendingPromotion.color}${piece.type.toUpperCase()}.svg`}
                      alt=""
                      style={{ width: 34, height: 34 }}
                    />
                    {piece.label}
                  </button>
                ))}
              </div>

              <button
                onClick={() => setPendingPromotion(null)}
                disabled={busy}
                style={{
                  marginTop: 14,
                  width: '100%',
                  padding: 11,
                  border: 0,
                  borderRadius: 9,
                  background: 'transparent',
                  color: '#aaa',
                  cursor: 'pointer',
                }}
              >
                Отмена
              </button>
            </div>
          </div>
        )}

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
          <div className="online-label">
            ИСТОРИЯ ХОДОВ
          </div>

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
                    <strong>
                      {history[index * 2 + 1] ?? '—'}
                    </strong>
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
            } catch (err) {
              setError(
                err instanceof Error
                  ? err.message
                  : 'Не удалось обновить партию.',
              );
            } finally {
              setLoadingRoom(false);
            }
          }}
          disabled={loadingRoom}
        >
          {loadingRoom ? (
            <Loader2 className="online-spin" size={17} />
          ) : (
            <RefreshCw size={17} />
          )}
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
