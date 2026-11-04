export interface Book {
  id: number;
  title: string;
  author: string;
  totalPages: number;
  isbn13: string | null;
  publisher: string | null;
  cover: string | null;
  description: string | null;
  category: string | null;   // 알라딘 카테고리 원문
  genre: string | null;      // 카테고리 두 번째 단계 (취향 분석용)
  createdAt: Date;
}
