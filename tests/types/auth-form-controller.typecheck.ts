import { AuthFormController, type AuthClientPort, type AuthUser, type AuthWindow, type AuthFormResult } from '../../src/application/auth-form-controller.ts';
declare const client: AuthClientPort;
const controller = new AuthFormController({ client, windowRef: window as AuthWindow, documentRef: document });
const signIn: Promise<AuthFormResult<AuthUser>> = controller.signIn();
const reset: Promise<AuthFormResult<boolean>> = controller.resetPassword();
void signIn;
void reset;
