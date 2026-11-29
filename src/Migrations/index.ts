import { Migration } from "./Migration";
import { InitialCreate } from "./20260501090522_InitialCreate";
import { AddBookFieldsAndUserBook } from "./20260522110929_AddBookFieldsAndUserBook";
import { AddEmailVerificationAndSocialLogin } from "./20261018120000_AddEmailVerificationAndSocialLogin";
import { AddReviewReactions } from "./20261103120000_AddReviewReactions";
import { AddBookGenreAndPreferredGenres } from "./20261103130000_AddBookGenreAndPreferredGenres";
import { CaseInsensitiveUserEmail } from "./20261105120000_CaseInsensitiveUserEmail";
import { AddForeignKeysAndCleanup } from "./20261105130000_AddForeignKeysAndCleanup";
import { AddReviewQueryIndexes } from "./20261105140000_AddReviewQueryIndexes";
import { AddBookLikes } from "./20261105150000_AddBookLikes";
import { AddBookRegisteredBy } from "./20261110120000_AddBookRegisteredBy";

import { AddUserBookManualCompletion } from "./20261116160000_AddUserBookManualCompletion";

import { AddUserBookActiveStatus } from "./20261116171500_AddUserBookActiveStatus";

import { AddPrivateReviewsAndComments } from "./20261120150000_AddPrivateReviewsAndComments";
import { AddBookRatings } from "./20261120160000_AddBookRatings";
import { AddMonthlyPopularBooks } from "./20261123120000_AddMonthlyPopularBooks";
import { AddPrivateBookMemos } from "./20261124120000_AddPrivateBookMemos";

import { IntegratePrivateMemos } from "./20261128120000_IntegratePrivateMemos";

// 적용 순서대로 나열 (새 마이그레이션은 아래에 추가)
export const migrations: Migration[] = [
  InitialCreate,
  AddBookFieldsAndUserBook,
  AddEmailVerificationAndSocialLogin,
  AddReviewReactions,
  AddBookGenreAndPreferredGenres,
  CaseInsensitiveUserEmail,
  AddForeignKeysAndCleanup,
  AddReviewQueryIndexes,
  AddBookLikes,
  AddBookRegisteredBy,
  AddUserBookManualCompletion,
  AddUserBookActiveStatus,
  AddPrivateReviewsAndComments,
  AddBookRatings,
  AddMonthlyPopularBooks,
  AddPrivateBookMemos,
  IntegratePrivateMemos,
];
