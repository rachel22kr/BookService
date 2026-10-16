export const InputValidator = {
  //검색어가 유효한지 검사하는 메서드
  isValidKeyword(keyword: string | null | undefined): boolean {
    // null, 빈 문자열, 공백 모두 탐색
    return !isNullOrWhiteSpace(keyword);
  },

  //페이지 번호가 유효한지 검사하는 메서드
  isValidPage(page: number, totalPages: number): boolean {
    return page >= 1 && page <= totalPages;
  },
};

export function isNullOrWhiteSpace(value: string | null | undefined): boolean {
  return value === null || value === undefined || value.trim() === "";
}
