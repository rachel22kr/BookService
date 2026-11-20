export interface ReviewCommentDto {
  id: number;
  writerId: number;
  writerName: string;
  content: string;
  createdAt: Date;
}
