export interface Book {
  id: number;
  title: string;
  author: string;
  totalPages: number;
  isbn13: string | null;
  publisher: string | null;
  cover: string | null;
  description: string | null;
  category: string | null;   // 분류 원문 (예: "KDC 813.7")
  genre: string | null;      // 취향 분석용 장르 (KDC 기준, 예: "소설")
  createdAt: Date;
}
