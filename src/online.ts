
import { supabase } from './supabase';

export type PlayerColor = 'w' | 'b';

export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

export type OnlineRoom = {
  id: string;
  code: string;

  white_player: string;
  black_player: string | null;

  white_nickname: string;
  black_nickname: string;

  fen: string;
  moves: string[];

  time_control: string;
  white_time_ms: number;
  black_time_ms: number;

  status: 'waiting' | 'active' | 'finished';
  winner: PlayerColor | null;

  draw_offer_by: string | null;
  end_reason: string | null;

  created_at: string;
  updated_at: string;
};

type RoomResponse = {
  room: OnlineRoom;
  playerId: string;
  color: PlayerColor;
};

const FUNCTION_NAME = 'clever-processor';

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return 'Неизвестная ошибка онлайн-игры';
}

function normalizeNickname(nickname: string): string {
  const cleaned = nickname.trim().slice(0, 18);
  return cleaned || 'Игрок';
}

async function ensureGuestSession() {
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError) {
    throw new Error(sessionError.message);
  }

  if (sessionData.session) {
    return sessionData.session;
  }

  const { data, error } = await supabase.auth.signInAnonymously();

  if (error) {
    throw new Error(
      `Не удалось войти в гостевой аккаунт: ${error.message}`
    );
  }

  if (!data.session) {
    throw new Error('Supabase не создал гостевую сессию');
  }

  return data.session;
}

async function callRoomsFunction<T>(
  body: Record<string, unknown>
): Promise<T> {
  const session = await ensureGuestSession();

  const { data, error } = await supabase.functions.invoke(
    FUNCTION_NAME,
    {
      body,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    }
  );

  if (error) {
    throw new Error(
      `Ошибка сервера онлайн-игры: ${getErrorMessage(error)}`
    );
  }

  if (!data) {
    throw new Error('Сервер вернул пустой ответ');
  }

  if (data.error) {
    throw new Error(String(data.error));
  }

  return data as T;
}

export async function createRoom(
  timeControl: string,
  nickname = 'Игрок'
): Promise<RoomResponse> {
  const result = await callRoomsFunction<RoomResponse>({
    action: 'create',
    timeControl,
    nickname: normalizeNickname(nickname),
  });

  if (!result.room?.id || !result.room?.code) {
    throw new Error('Сервер создал некорректную комнату');
  }

  return result;
}

export async function joinRoom(
  code: string,
  nickname = 'Игрок'
): Promise<RoomResponse> {
  const normalizedCode = code.trim().toUpperCase();

  if (!normalizedCode) {
    throw new Error('Введи код комнаты');
  }

  const result = await callRoomsFunction<RoomResponse>({
    action: 'join',
    code: normalizedCode,
    nickname: normalizeNickname(nickname),
  });

  if (!result.room?.id) {
    throw new Error('Не удалось подключиться к комнате');
  }

  return result;
}

export async function makeMove(
  roomId: string,
  from: string,
  to: string,
  promotion: PromotionPiece = 'q'
): Promise<OnlineRoom> {
  const result = await callRoomsFunction<{
    room: OnlineRoom;
  }>({
    action: 'move',
    roomId,
    from,
    to,
    promotion,
  });

  if (!result.room?.id) {
    throw new Error('Сервер не подтвердил ход');
  }

  return result.room;
}

export async function offerDraw(
  roomId: string
): Promise<OnlineRoom> {
  const result = await callRoomsFunction<{
    room: OnlineRoom;
  }>({
    action: 'offer_draw',
    roomId,
  });

  if (!result.room?.id) {
    throw new Error('Не удалось предложить ничью');
  }

  return result.room;
}

export async function respondToDraw(
  roomId: string,
  accept: boolean
): Promise<OnlineRoom> {
  const result = await callRoomsFunction<{
    room: OnlineRoom;
  }>({
    action: 'respond_draw',
    roomId,
    accept,
  });

  if (!result.room?.id) {
    throw new Error('Не удалось ответить на предложение ничьей');
  }

  return result.room;
}

export async function resignRoom(
  roomId: string
): Promise<OnlineRoom> {
  const result = await callRoomsFunction<{
    room: OnlineRoom;
  }>({
    action: 'resign',
    roomId,
  });

  if (!result.room?.id) {
    throw new Error('Не удалось завершить партию');
  }

  return result.room;
}

export async function getRoom(
  roomId: string
): Promise<OnlineRoom> {
  await ensureGuestSession();

  const { data, error } = await supabase
    .from('online_rooms')
    .select('*')
    .eq('id', roomId)
    .single();

  if (error) {
    throw new Error(
      `Не удалось получить комнату: ${error.message}`
    );
  }

  if (!data) {
    throw new Error('Комната не найдена');
  }

  return data as OnlineRoom;
}

export function subscribeToRoom(
  roomId: string,
  onUpdate: (room: OnlineRoom) => void
) {
  const channel = supabase
    .channel(`online-room-${roomId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'online_rooms',
        filter: `id=eq.${roomId}`,
      },
      (payload) => {
        onUpdate(payload.new as OnlineRoom);
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
