// 읽고 싶은 책(좋아요한 책) 항목
export interface LikedBookDto {
  bookId: number;
  title: string;
  author: string;
  totalPages: number;
  cover: string | null;
  publisher: string | null;
  isbn13: string | null;
  likedAt: Date;
  inShelf: boolean;   // 내 책장에도 담겨 있는지
}
