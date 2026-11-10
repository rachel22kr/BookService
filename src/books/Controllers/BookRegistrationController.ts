import { RequestHandler, Router } from "express";
import { action, bindBody } from "../../Common/Http/ModelBinding";
import { getUserId } from "../../Common/Http/Authentication";
import { ExternalServiceError, TooManyRequestsError, ValidationError, errorMessage } from "../../Common/Http/Errors";
import { RegisterBookDto, RegisterBookDtoDefaults, RegisterBookDtoSchema } from "../Dtos/RegisterBookDto";
import { BookRegistrationService } from "../Services/BookRegistrationService";

// api/library/books  [Authorize]
export function BookRegistrationController(
  registrationService: Pick<BookRegistrationService, "registerBook">,
  authorize: RequestHandler
): Router {
  const router = Router();

  // 도서 직접 등록: 새로 만들면 201, 이미 있던 책이면 200
  router.post("/", authorize, action(async (req, res) => {
    const dto = bindBody<RegisterBookDto>(req, RegisterBookDtoSchema, RegisterBookDtoDefaults);
    try {
      const userId = getUserId(req);
      const result = await registrationService.registerBook(userId, dto);
      return res.status(result.source === "existing" ? 200 : 201).json(result);
    } catch (ex) {
      if (ex instanceof ValidationError)
        return res.status(400).json({ message: ex.message, errors: ex.errors });
      if (ex instanceof TooManyRequestsError)
        return res.status(429).json({ message: ex.message });
      if (ex instanceof ExternalServiceError)
        return res.status(ex.status).json({ message: ex.message });
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  return router;
}
