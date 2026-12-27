import {
  normalizeEmail, validateEmail, validateLoginCredentials,
  validatePasswordForRegistration, validateRegistrationCredentials,
  type ValidationResult, type LoginCredentials, type RegistrationCredentials
} from '../../src/domain/auth-credentials.js';
import { normalizeUsername, validateUsername, type UsernameValidation } from '../../src/domain/username.js';

const email: string = normalizeEmail(' TEST@EXAMPLE.COM ');
const validEmail: ValidationResult<{ readonly email: string }> = validateEmail('test@example.com');
const login: ValidationResult<LoginCredentials> = validateLoginCredentials('test@example.com', 'password');
const registration: ValidationResult<RegistrationCredentials> = validateRegistrationCredentials('test@example.com', 'password', 'password');
const registrationPassword = validatePasswordForRegistration('password', 'password');
const username: string = normalizeUsername('@Example_123');
const validUsername: UsernameValidation = validateUsername('@Example_123');

if (login.ok) {
  const address: string = login.email;
  const password: string = login.password;
  void address; void password;
} else {
  const message: string = login.error;
  void message;
}
if (validUsername.ok) {
  const handle: string = validUsername.username;
  void handle;
} else {
  const message: string = validUsername.error;
  void message;
}

// @ts-expect-error a successful email result always carries an email.
const missingEmail: ValidationResult<{ readonly email: string }> = { ok: true };
// @ts-expect-error a failed validation cannot be used as credentials.
const invalidLogin: LoginCredentials = { email: 'test@example.com', password: 'password', ok: false, error: 'invalid' };
void email; void validEmail; void registration; void registrationPassword; void username;
void missingEmail; void invalidLogin;
