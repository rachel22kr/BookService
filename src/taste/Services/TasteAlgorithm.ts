// 취향 그룹 · 도서 추천 계산 (DB 없이 동작하는 순수 함수)
//
// 1. 취향 벡터: 사용자별 장르 가중치 합 (선호 장르 + 책장 + 한줄평 + 반응, 가중치는 TASTE_WEIGHTS)
// 2. 취향 그룹: 벡터에서 가중치가 가장 큰 장르. 같은 대표 장르를 가진 사용자끼리 한 그룹
// 3. 비슷한 독자: 취향 벡터 코사인 유사도 상위 SIMILAR_READERS_K명 (유사도 > 0)
// 4. 추천 점수 = 장르 일치 0.5 + 비슷한 독자가 읽은 책 0.35 + 인기 0.15 (각 0~1)
//    취향 정보가 전혀 없으면(신규 사용자) 인기 점수만 사용

export const TASTE_WEIGHTS = {
  preferredGenre: 3,      // 마이페이지에서 고른 선호 장르
  shelfBook: 1,           // 책장에 담은 책 (+ 읽은 비율만큼 최대 1 추가)
  shelfProgressMax: 1,
  review: 0.5,            // 한줄평 1개
  reaction: 0.25,         // 다른 사람 한줄평에 남긴 반응 1개
};

export const SCORE_WEIGHTS = { genre: 0.5, similarReaders: 0.35, popularity: 0.15 };
export const SIMILAR_READERS_K = 20;

export type TasteVector = Map<string, number>;

export interface GenreSignal { userId: number; genre: string; weight: number; }
export interface ReadRecord { userId: number; bookId: number; }
export interface CandidateBook { id: number; genre: string | null; }

export interface ScoredBook {
  bookId: number;
  score: number;
  reasons: string[];
}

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

export function recommend(
  userId: number,
  vectors: Map<number, TasteVector>,
  records: ReadRecord[],
  books: CandidateBook[],
  take: number
): ScoredBook[] {
  const readersOf = new Map<number, Set<number>>();   // bookId → 읽은 사용자
  for (const { userId: u, bookId } of records) {
    const set = readersOf.get(bookId) ?? new Set<number>();
    set.add(u);
    readersOf.set(bookId, set);
  }
  const maxReaders = Math.max(0, ...[...readersOf.values()].map((s) => s.size));

  const mine = vectors.get(userId);
  const maxWeight = Math.max(0, ...(mine?.values() ?? []));
  const similar = similarReaders(userId, vectors);
  const similarTotal = similar.reduce((sum, s) => sum + s.similarity, 0);

  const scored: (ScoredBook & { readers: number })[] = [];
  for (const book of books) {
    const readers = readersOf.get(book.id) ?? new Set<number>();
    if (readers.has(userId)) continue;   // 이미 책장에 있거나 한줄평을 쓴 책

    const popularity = maxReaders > 0 ? Math.log1p(readers.size) / Math.log1p(maxReaders) : 0;
    const genreWeight = book.genre && mine ? mine.get(book.genre) ?? 0 : 0;
    const genreScore = maxWeight > 0 ? genreWeight / maxWeight : 0;
    const similarWhoRead = similar.filter((s) => readers.has(s.userId));
    const similarScore = similarTotal > 0
      ? similarWhoRead.reduce((sum, s) => sum + s.similarity, 0) / similarTotal
      : 0;

    const score = mine
      ? SCORE_WEIGHTS.genre * genreScore + SCORE_WEIGHTS.similarReaders * similarScore + SCORE_WEIGHTS.popularity * popularity
      : popularity;
    if (score <= 0) continue;

    const reasons: string[] = [];
    if (genreScore > 0) reasons.push(`관심 장르 '${book.genre}'`);
    if (similarWhoRead.length > 0) reasons.push(`취향이 비슷한 독자 ${similarWhoRead.length}명이 읽은 책`);
    if (readers.size >= 2) reasons.push(`${readers.size}명이 읽고 있는 책`);

    scored.push({ bookId: book.id, score: Math.round(score * 1000) / 1000, reasons, readers: readers.size });
  }

  return scored
    .sort((x, y) => y.score - x.score || y.readers - x.readers || y.bookId - x.bookId)
    .slice(0, take)
    .map(({ readers: _readers, ...rest }) => rest);
}
