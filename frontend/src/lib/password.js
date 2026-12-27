export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_HINT =
  "Use 8–128 characters with a lowercase letter, an uppercase letter, a number and a symbol.";

/**
 * Per-requirement checks mirroring the backend password policy
 * (auth.py password_policy_error): 8-128 chars, lowercase, uppercase,
 * number and symbol.
 */
export function passwordChecks(password) {
  const value = typeof password === "string" ? password : "";
  return {
    length: value.length >= PASSWORD_MIN_LENGTH && value.length <= PASSWORD_MAX_LENGTH,
    lower: /[a-z]/.test(value),
    upper: /[A-Z]/.test(value),
    number: /[0-9]/.test(value),
    symbol: /[^A-Za-z0-9]/.test(value),
  };
}

export function passwordValid(password) {
  const checks = passwordChecks(password);
  return Object.values(checks).every(Boolean);
}
