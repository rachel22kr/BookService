// 선택 가능한 장르와 등록 도서 수 (미등록 장르는 0권)
export interface GenreOptionDto {
  genre: string;
  bookCount: number;
}

// 내 취향 요약
export interface TasteProfileDto {
  preferredGenres: string[];                         // 마이페이지에서 고른 선호 장르
  topGenres: { genre: string; share: number }[];     // 취향 벡터 상위 5개, share는 전체 대비 비율(0~1)
  group: TasteGroupDto | null;                       // 취향 정보가 없으면 null
  similarReaderCount: number;                        // 취향이 비슷한 독자 수 (최대 20)
}

// 취향 그룹: 대표 장르가 같은 사용자 모임
export interface TasteGroupDto {
  genre: string;
  memberCount: number;   // 나 포함
}

export const RECOMMENDATION_SORTS = ["popular", "shelfCount", "likeCount", "averageRating"] as const;
export type RecommendationSort = typeof RECOMMENDATION_SORTS[number];

// 추천 도서 (책장 추가는 isbn13으로 POST /api/mybooks)
export interface RecommendationDto {
  bookId: number | null;
  title: string;
  author: string;
  publisher: string | null;
  cover: string | null;
  isbn13: string;
  totalPages: number;
  genre: string | null;
  score: number;        // 0~1
  reasons: string[];    // 화면에 보여줄 추천 이유
  shelfCount: number;
  likeCount: number;      // 하트(읽고 싶은 책)를 누른 독자 수
  reactionCount: number;  // 한줄평 좋아요·공감 합계
  averageRating: number | null;
}

export const MAX_PREFERRED_GENRES = 5;
export const MAX_GENRE_LENGTH = 30;
