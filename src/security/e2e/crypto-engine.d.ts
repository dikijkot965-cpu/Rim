export interface RimE2ECryptoEngineOptions {
  cryptoRef?: Crypto;
}
export interface RimE2ESignedPreKey {
  keyId: string | number;
  publicKey: JsonWebKey;
  signature: string;
}
export class RimE2ECryptoEngine {
  constructor(options?: RimE2ECryptoEngineOptions);
  verifySignedPrekey(identitySignPublicKey: JsonWebKey, signedPrekey: RimE2ESignedPreKey): Promise<boolean>;
}
