// 취향 그룹 계산 (DB 없이 동작하는 순수 함수)
//
// 1. 취향 벡터: 사용자별 장르 가중치 합 (선호 장르 + 책장 + 한줄평 + 반응, 가중치는 TASTE_WEIGHTS)
// 2. 취향 그룹: 벡터에서 가중치가 가장 큰 장르. 같은 대표 장르를 가진 사용자끼리 한 그룹
// 3. 비슷한 독자: 취향 벡터 코사인 유사도 상위 SIMILAR_READERS_K명 (유사도 > 0)

export const TASTE_WEIGHTS = {
  preferredGenre: 3,      // 마이페이지에서 고른 선호 장르
  shelfBook: 1,           // 책장에 담은 책 (+ 읽은 비율만큼 최대 1 추가)
  shelfProgressMax: 1,
  review: 0.5,            // 한줄평 1개
  reaction: 0.25,         // 다른 사람 한줄평에 남긴 반응 1개
};

export const SIMILAR_READERS_K = 20;

export type TasteVector = Map<string, number>;

export interface GenreSignal { userId: number; genre: string; weight: number; }
export function buildVectors(signals: GenreSignal[]): Map<number, TasteVector> {
  const vectors = new Map<number, TasteVector>();
  for (const { userId, genre, weight } of signals) {
    if (weight <= 0) continue;
    const vec = vectors.get(userId) ?? new Map<string, number>();
    vec.set(genre, (vec.get(genre) ?? 0) + weight);
    vectors.set(userId, vec);
  }
  return vectors;
}

export function cosine(a: TasteVector, b: TasteVector): number {
  let dot = 0, normA = 0, normB = 0;
  for (const [genre, w] of a) {
    normA += w * w;
    dot += w * (b.get(genre) ?? 0);
  }
  for (const w of b.values()) normB += w * w;
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
}

// 가중치 내림차순 (같으면 장르 이름순)
export function rankGenres(vec: TasteVector | undefined): { genre: string; weight: number }[] {
  return [...(vec ?? new Map<string, number>())]
    .map(([genre, weight]) => ({ genre, weight }))
    .sort((x, y) => y.weight - x.weight || x.genre.localeCompare(y.genre));
}

export function topGenre(vec: TasteVector | undefined): string | null {
  return rankGenres(vec)[0]?.genre ?? null;
}

export function similarReaders(
  userId: number,
  vectors: Map<number, TasteVector>,
  k = SIMILAR_READERS_K
): { userId: number; similarity: number }[] {
  const mine = vectors.get(userId);
  if (!mine) return [];
  const result: { userId: number; similarity: number }[] = [];
  for (const [other, vec] of vectors) {
    if (other === userId) continue;
    const similarity = cosine(mine, vec);
    if (similarity > 0) result.push({ userId: other, similarity });
  }
  return result.sort((x, y) => y.similarity - x.similarity || x.userId - y.userId).slice(0, k);
}
