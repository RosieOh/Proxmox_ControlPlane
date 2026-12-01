/**
 * 마지막으로 받은 조회 결과를 이 Mac(localStorage)에 둡니다.
 * 연결이 끊긴 채 앱을 켜도 직전 값을 먼저 보여 주고, 언제 값인지 함께 표시합니다.
 * 서버 비밀값은 없고 화면에 보이는 상태 값만 저장합니다.
 */
const PREFIX = "proxmox-dashboard.cache.v1.";
/** 이보다 오래된 값은 보여 주지 않습니다 (서버 구성이 바뀌었을 수 있음). */
export const CACHE_MAX_AGE_MS = 7 * 24 * 3600_000;

type Entry<T> = { at: number; data: T };

export function readCache<T>(key: string, now = Date.now()): Entry<T> | undefined {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return undefined;
    const e = JSON.parse(raw) as Entry<T>;
    return typeof e?.at === "number" && now - e.at <= CACHE_MAX_AGE_MS ? e : undefined;
  } catch {
    return undefined;
  }
}

export function writeCache<T>(key: string, data: T, now = Date.now()) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ at: now, data }));
  } catch {
    /* 저장 공간이 없거나 막혀 있으면 캐시 없이 동작 */
  }
}

/**
 * useQuery 옵션: 저장된 값을 처음 값으로 쓰고(받은 시각 그대로), 새로 받으면 저장합니다.
 * 처음 값의 시각이 과거라 화면을 열면 바로 새로 받습니다.
 * 저장소는 쿼리를 처음 만들 때만 읽습니다 (화면을 그릴 때마다 읽지 않게 함수로 넘김).
 */
export function cached<T>(key: string, fetch: () => Promise<T>) {
  return {
    queryKey: [key],
    queryFn: async () => {
      const data = await fetch();
      writeCache(key, data);
      return data;
    },
    initialData: () => readCache<T>(key)?.data,
    initialDataUpdatedAt: () => readCache<T>(key)?.at,
  };
}
