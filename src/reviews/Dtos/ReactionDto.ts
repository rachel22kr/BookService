// 한줄평 반응 종류: like(좋아요), empathy(공감)
export const REACTION_TYPES = ["like", "empathy"] as const;
export type ReactionType = (typeof REACTION_TYPES)[number];

export function isReactionType(value: string): value is ReactionType {
  return (REACTION_TYPES as readonly string[]).includes(value);
}

// 반응 추가/취소 후 해당 한줄평의 최신 집계
export interface ReactionSummaryDto {
  reviewId: number;
  likeCount: number;
  empathyCount: number;
  myReactions: ReactionType[];  // 요청한 사용자가 누른 반응
}
