import { supabase } from './supabase';

export type OnlineRoom = {
  id: string;
  code: string;
  white_player: string;
  black_player: string | null;
  fen: string;
  moves: string[];
  time_control: string;
  white_time_ms: number;
  black_time_ms: number;
  status: 'waiting' | 'active' | 'finished';
  winner: 'w' | 'b' | null;
  created_at: string;
  updated_at: string;
};

export type PlayerColor = 'w' | 'b';

type RoomsResponse = {
  room: OnlineRoom;
  color: PlayerColor;
  error?: string;
};

export async function ensureGuestSession() {
  const { data, error } = await supabase.auth.getSession();

  if (error) {
    throw new Error(`Ошибка авторизации: ${error.message}`);
  }

  if (data.session) {
    return data.session;
  }

  const { data: guestData, error: guestError } =
    await supabase.auth.signInAnonymously();

  if (guestError) {
    throw new Error(
      `Не удалось создать гостевой аккаунт: ${guestError.message}`,
    );
  }

  if (!guestData.session) {
    throw new Error('Гостевой аккаунт не был создан.');
  }

  return guestData.session;
}

async function callRoomsFunction(
  body: Record<string, unknown>,
): Promise<RoomsResponse> {
  await ensureGuestSession();

  const { data, error } = await supabase.functions.invoke(
    'clever-processor',
    { body },
  );

  if (error) {
    throw new Error(
      error.message || 'Не удалось связаться с сервером.',
    );
  }

  if (!data) {
    throw new Error('Сервер вернул пустой ответ.');
  }

  if (data.error) {
    throw new Error(String(data.error));
  }

  if (!data.room) {
    throw new Error('Сервер не вернул данные комнаты.');
  }

  return data as RoomsResponse;
}

export async function createRoom(timeControl: string) {
  const data = await callRoomsFunction({
    action: 'create',
    timeControl,
  });

  if (data.color !== 'w') {
    throw new Error('Сервер вернул неправильный цвет игрока.');
  }

  return {
    room: data.room,
    playerId: data.room.white_player,
    color: data.color,
  };
}

export async function joinRoom(code: string) {
  const normalizedCode = code.trim().toUpperCase();

  if (normalizedCode.length !== 6) {
    throw new Error('Код комнаты должен состоять из 6 символов.');
  }

  const data = await callRoomsFunction({
    action: 'join',
    code: normalizedCode,
  });

  const room = data.room;
  const color = data.color;

  if (color !== 'b' && color !== 'w') {
    throw new Error('Сервер вернул неправильный цвет игрока.');
  }

  return {
    room,
    playerId:
      color === 'w'
        ? room.white_player
        : room.black_player,
    color,
  };
}

export async function makeMove(
  roomId: string,
  from: string,
  to: string,
  promotion: 'q' | 'r' | 'b' | 'n' = 'q',
): Promise<OnlineRoom> {
  const data = await callRoomsFunction({
    action: 'move',
    roomId,
    from,
    to,
    promotion,
  });

  return data.room;
}

export async function getRoom(
  roomId: string,
): Promise<OnlineRoom> {
  await ensureGuestSession();

  const { data, error } = await supabase
    .from('online_rooms')
    .select('*')
    .eq('id', roomId)
    .single();

  if (error) {
    throw new Error(
      `Не удалось загрузить комнату: ${error.message}`,
    );
  }

  if (!data) {
    throw new Error('Комната не найдена.');
  }

  return data as OnlineRoom;
}

export function subscribeToRoom(
  roomId: string,
  onUpdate: (room: OnlineRoom) => void,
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
      },
    )
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR') {
        console.error('Ошибка подключения к Realtime.');
      }

      if (status === 'TIMED_OUT') {
        console.error('Превышено время подключения Realtime.');
      }
    });

  return () => {
    void supabase.removeChannel(channel);
  };
}