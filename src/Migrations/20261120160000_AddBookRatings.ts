import { Migration } from "./Migration";

export const AddBookRatings: Migration = {
  id: "20261120160000_AddBookRatings",
  up: [`CREATE TABLE "BookRatings" (
    "BookId" integer NOT NULL REFERENCES "Books" ("Id") ON DELETE CASCADE,
    "UserId" integer NOT NULL REFERENCES "Users" ("Id") ON DELETE CASCADE,
    "HalfStars" smallint NOT NULL CHECK ("HalfStars" BETWEEN 1 AND 10),
    PRIMARY KEY ("BookId", "UserId")
  );`],
  down: [`DROP TABLE "BookRatings";`],
};
