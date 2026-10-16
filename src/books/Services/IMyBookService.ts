import { AddMyBookDto } from "../Dtos/AddMyBookDto";
import { MyBookDto } from "../Dtos/MyBookDto";
import { UpdatePageDto } from "../Dtos/UpdatePageDto";

export interface IMyBookService {
  addBook(userId: number, dto: AddMyBookDto): Promise<MyBookDto>;
  getMyBooks(userId: number): Promise<MyBookDto[]>;
  removeBook(userId: number, bookId: number): Promise<void>;
  updatePage(userId: number, bookId: number, dto: UpdatePageDto): Promise<MyBookDto>;
}
