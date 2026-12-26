import { FinancialRecipientResolver, type FinancialRecipientProfileRepository } from '../../src/application/financial-recipient-resolver.ts';
const repository: FinancialRecipientProfileRepository = {
  async getByUsername(username) {
    return { ok: true, value: { id: '123e4567-e89b-42d3-a456-426614174000', username, display_name: 'Member' } };
  }
};
const resolver = new FinancialRecipientResolver({ profileRepository: repository });
void resolver.resolve('@member');
// @ts-expect-error a profile repository must implement username lookup
new FinancialRecipientResolver({ profileRepository: {} });
