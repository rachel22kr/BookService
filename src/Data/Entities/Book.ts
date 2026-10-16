export interface Book {
  id: number;
  title: string;
  author: string;
  totalPages: number;
  isbn13: string | null;
  publisher: string | null;
  cover: string | null;
  description: string | null;
  createdAt: Date;
}
