import { Migration } from "./Migration";
import { InitialCreate } from "./20260501090522_InitialCreate";
import { AddBookFieldsAndUserBook } from "./20260522110929_AddBookFieldsAndUserBook";
import { AddEmailVerificationAndSocialLogin } from "./20261018120000_AddEmailVerificationAndSocialLogin";
import { AddReviewReactions } from "./20261103120000_AddReviewReactions";
import { AddBookGenreAndPreferredGenres } from "./20261103130000_AddBookGenreAndPreferredGenres";

// 적용 순서대로 나열 (새 마이그레이션은 아래에 추가)
export const migrations: Migration[] = [
  InitialCreate,
  AddBookFieldsAndUserBook,
  AddEmailVerificationAndSocialLogin,
  AddReviewReactions,
  AddBookGenreAndPreferredGenres,
];
