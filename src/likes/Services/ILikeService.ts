import { LikeBookDto } from "../Dtos/LikeBookDto";
import { LikedBookDto } from "../Dtos/LikedBookDto";

export interface ILikeService {
  getLikedBooks(userId: number): Promise<LikedBookDto[]>;
  likeBook(userId: number, dto: LikeBookDto): Promise<LikedBookDto>;
  unlikeBook(userId: number, bookId: number): Promise<void>;
}
