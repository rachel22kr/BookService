import { Router } from "express";
import { action, bindBody } from "../../Common/Http/ModelBinding";
import { UnauthorizedAccessError, errorMessage } from "../../Common/Http/Errors";
import { LoginDto, LoginDtoDefaults, LoginDtoSchema } from "../Dtos/Auth/LoginDto";
import { SignupDto, SignupDtoDefaults, SignupDtoSchema } from "../Dtos/Auth/SignupDto";
import { IAuthService } from "../Services/IAuthService";

// api/auth
export function AuthController(authService: IAuthService): Router {
  const router = Router();

  router.post("/register", action(async (req, res) => {
    const dto = bindBody<SignupDto>(req, SignupDtoSchema, SignupDtoDefaults);
    try {
      const result = await authService.register(dto);
      return res.status(200).json(result);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  router.post("/login", action(async (req, res) => {
    const dto = bindBody<LoginDto>(req, LoginDtoSchema, LoginDtoDefaults);
    try {
      const result = await authService.login(dto);
      return res.status(200).json(result);
    } catch (ex) {
      if (ex instanceof UnauthorizedAccessError)
        return res.status(401).json({ message: ex.message });
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  return router;
}
