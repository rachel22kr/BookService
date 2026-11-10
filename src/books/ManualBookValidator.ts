import { ValidationError } from "../Common/Http/Errors";
import { RegisterBookDto } from "./Dtos/RegisterBookDto";
import { BOOK_GENRES } from "./Genre";

// 도서 직접 등록 입력값 검증
// Books는 모든 사용자가 같이 보는 공유 데이터라, 한 사람이 넣은 비정상 값이 다른 사람 화면·검색·추천에 그대로 퍼진다.
// 그래서 "고쳐서 저장"보다 "이상하면 거부"를 기본으로 한다. (앞뒤 공백·연속 공백 정리, 유니코드 정규화만 허용)

export const MANUAL_BOOK_LIMITS = {
  titleMaxLength: 200,
  authorMaxLength: 100,
  publisherMaxLength: 100,
  coverMaxLength: 500,
  minPages: 1,
  maxPages: 19999,       // parsePageCount와 같은 상한
  maxRepeatedChars: 20,  // 같은 글자 연속 반복 한도
};

export interface ManualBookInput {
  title: string;
  author: string;
  totalPages: number;
  isbn13: string;
  publisher: string | null;
  cover: string | null;
  genre: string | null;
}

// 제어 문자 (개행·탭 포함): 로그 위조, 화면 깨짐 방지
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/;
// 보이지 않는 문자·글자 방향 바꾸는 문자: 같은 제목처럼 보이는 위장 데이터, 표시 순서 조작 방지
const INVISIBLE_CHARS = /[­​-‏‪-‮⁠-⁤⁦-⁩﻿]/;
// HTML 태그 재료: 저장형 XSS 방지 (React는 기본으로 이스케이프하지만, 다른 화면·내보내기까지 고려해 저장 단계에서 차단)
const MARKUP_CHARS = /[<>]/;
// 글자나 숫자가 하나는 있어야 함 ("!!!", "---" 같은 무의미 입력 차단)
const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const REPEATED_CHAR = new RegExp(`(.)\\1{${MANUAL_BOOK_LIMITS.maxRepeatedChars - 1},}`, "u");

type Errors = Record<string, string[]>;

function addError(errors: Errors, field: string, message: string) {
  (errors[field] ??= []).push(message);
}

// 문자열 공통 검사. 통과하면 정리된 값, 실패하면 undefined
function cleanText(
  errors: Errors,
  field: string,
  label: string,
  raw: string | null | undefined,
  maxLength: number,
  required: boolean
): string | null | undefined {
  if (raw === null || raw === undefined || raw.trim() === "") {
    if (required) addError(errors, field, `${label}을(를) 입력해주세요.`);
    return null;
  }
  if (CONTROL_CHARS.test(raw)) {
    addError(errors, field, `${label}에 줄바꿈·탭 같은 제어 문자를 넣을 수 없습니다.`);
    return undefined;
  }
  if (INVISIBLE_CHARS.test(raw)) {
    addError(errors, field, `${label}에 보이지 않는 특수 문자를 넣을 수 없습니다.`);
    return undefined;
  }
  if (MARKUP_CHARS.test(raw)) {
    addError(errors, field, `${label}에 < 또는 > 문자를 넣을 수 없습니다.`);
    return undefined;
  }

  const value = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if ([...value].length > maxLength) {
    addError(errors, field, `${label}은(는) ${maxLength}자 이하로 입력해주세요.`);
    return undefined;
  }
  if (!HAS_LETTER_OR_DIGIT.test(value)) {
    addError(errors, field, `${label}에는 글자나 숫자가 하나 이상 있어야 합니다.`);
    return undefined;
  }
  if (REPEATED_CHAR.test(value)) {
    addError(errors, field, `${label}에 같은 글자를 너무 많이 반복했습니다.`);
    return undefined;
  }
  return value;
}

// ISBN13: 하이픈·공백은 빼고 숫자 13자리, 978/979로 시작, 체크 숫자 일치
export function normalizeIsbn13(raw: string | null | undefined): string | null {
  const value = (raw ?? "").replace(/[-\s]/g, "");
  if (!/^97[89]\d{10}$/.test(value)) return null;
  const sum = [...value.slice(0, 12)].reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === Number(value[12]) ? value : null;
}

// 표지 주소: https만, 계정 정보 포함 금지 (javascript:, data:, http: 등 차단)
function cleanCover(errors: Errors, raw: string | null | undefined): string | null | undefined {
  if (raw === null || raw === undefined || raw.trim() === "") return null;
  const value = raw.trim();
  if (value.length > MANUAL_BOOK_LIMITS.coverMaxLength || CONTROL_CHARS.test(value) || INVISIBLE_CHARS.test(value)) {
    addError(errors, "cover", "표지 이미지 주소가 올바르지 않습니다.");
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    addError(errors, "cover", "표지 이미지 주소가 올바르지 않습니다.");
    return undefined;
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    addError(errors, "cover", "표지 이미지 주소는 https:// 로 시작해야 합니다.");
    return undefined;
  }
  return url.href;
}

// 검증 + 정리. 하나라도 틀리면 필드별 오류를 모아 ValidationError
export function validateManualBook(dto: RegisterBookDto): ManualBookInput {
  const errors: Errors = {};
  const L = MANUAL_BOOK_LIMITS;

  const title = cleanText(errors, "title", "제목", dto.title, L.titleMaxLength, true);
  const author = cleanText(errors, "author", "저자", dto.author, L.authorMaxLength, true);
  const publisher = cleanText(errors, "publisher", "출판사", dto.publisher, L.publisherMaxLength, false);

  if (!Number.isInteger(dto.totalPages) || dto.totalPages < L.minPages || dto.totalPages > L.maxPages)
    addError(errors, "totalPages", `전체 페이지 수는 ${L.minPages}~${L.maxPages} 사이의 정수로 입력해주세요.`);

  const isbn13 = normalizeIsbn13(dto.isbn13);
  if (isbn13 === null)
    addError(errors, "isbn13", "올바른 ISBN13이 아닙니다. (978 또는 979로 시작하는 13자리, 끝자리 검증 숫자 확인)");

  const cover = cleanCover(errors, dto.cover);

  let genre: string | null = null;
  if (dto.genre !== null && dto.genre !== undefined && dto.genre.trim() !== "") {
    genre = dto.genre.trim();
    if (!BOOK_GENRES.includes(genre))
      addError(errors, "genre", `장르는 다음 중 하나여야 합니다: ${BOOK_GENRES.join(", ")}`);
  }

  if (Object.keys(errors).length > 0) throw new ValidationError(errors);

  return {
    title: title!,
    author: author!,
    totalPages: dto.totalPages,
    isbn13: isbn13!,
    publisher: publisher ?? null,
    cover: cover ?? null,
    genre,
  };
}
