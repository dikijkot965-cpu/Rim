import { MemberCardController, type MemberCardClient } from '../src/application/member-card-controller.ts';
const client = {} as MemberCardClient;
const controller = new MemberCardController({ client, getUser: () => ({ id: 'user-1' }), getProfile: () => ({ member_number: 1 }) });
void controller.open();
// @ts-expect-error The user accessor must be a function.
new MemberCardController({ getUser: 'user-1' });
