import { Migration } from "./Migration";

// 월간 인기 도서 (도서관 정보나루 인기대출도서). 달마다 한 번 받아서 저장해 두고 그대로 보여준다.
export const AddMonthlyPopularBooks: Migration = {
  id: "20261123120000_AddMonthlyPopularBooks",
  up: [`CREATE TABLE "MonthlyPopularBooks" (
    "Month" character(7) NOT NULL,
    "Rank" smallint NOT NULL CHECK ("Rank" > 0),
    "Isbn13" text NOT NULL,
    "Title" text NOT NULL,
    "Author" text NOT NULL,
    "Publisher" text NOT NULL,
    "Cover" text NOT NULL,
    "ClassNo" text NOT NULL,
    "LoanCount" integer NOT NULL,
    "FetchedAt" timestamp with time zone NOT NULL,
    PRIMARY KEY ("Month", "Rank")
  );`],
  down: [`DROP TABLE "MonthlyPopularBooks";`],
};
