import eslint from "@eslint/js";
import typescript from "typescript-eslint";

export default typescript.config(
  { ignores: ["dist/**", "test-results/**", "playwright-report/**", "coverage/**", ".local/**"] },
  eslint.configs.recommended,
  ...typescript.configs.recommended,
);
