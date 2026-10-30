import { randomBytes } from "crypto";

// OAuth 진행 상태 / 1회용 교환 코드 (메모리 보관)
// 서버 인스턴스가 하나라는 전제. 여러 대로 늘리면 DB나 Redis로 옮겨야 함

const STATE_TTL_MS = 10 * 60 * 1000;
const CODE_TTL_MS = 60 * 1000;

export interface PendingLogin {
  redirectUri: string; // 앱의 루프백 주소
  clientState?: string; // 앱이 넘긴 state (돌려줄 때 그대로 붙임)
}

interface Entry<T> {
  value: T;
  expiresAt: number;
}

function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export class OAuthStateStore {
  private readonly states = new Map<string, Entry<PendingLogin>>();
  private readonly codes = new Map<string, Entry<number>>();

  createState(pending: PendingLogin): string {
    this.sweep();
    const state = newToken();
    this.states.set(state, { value: pending, expiresAt: Date.now() + STATE_TTL_MS });
    return state;
  }

  // 꺼내면 바로 삭제 (1회용)
  takeState(state: string): PendingLogin | undefined {
    return this.take(this.states, state);
  }

  issueCode(userId: number): string {
    this.sweep();
    const code = newToken();
    this.codes.set(code, { value: userId, expiresAt: Date.now() + CODE_TTL_MS });
    return code;
  }

  takeCode(code: string): number | undefined {
    return this.take(this.codes, code);
  }

  private take<T>(map: Map<string, Entry<T>>, key: string): T | undefined {
    const entry = map.get(key);
    if (!entry) return undefined;
    map.delete(key);
    return entry.expiresAt > Date.now() ? entry.value : undefined;
  }

  private sweep() {
    const now = Date.now();
    for (const map of [this.states, this.codes] as Map<string, Entry<unknown>>[]) {
      for (const [k, v] of map) if (v.expiresAt <= now) map.delete(k);
    }
  }
}
