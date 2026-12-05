import { Keypair, WebAuth } from "@stellar/stellar-sdk";
import type { Config } from "../config.js";

const CHALLENGE_TIMEOUT_SECS = 300;

export interface Sep10 {
  challenge(account: string): string;
  verify(transaction: string): string;
}

export function createSep10(config: Config): Sep10 {
  const signingKeypair = Keypair.fromSecret(config.AUTH_SIGNING_SECRET);
  const serverAccount = signingKeypair.publicKey();

  return {
    challenge(account: string): string {
      return WebAuth.buildChallengeTx(
        signingKeypair,
        account,
        config.AUTH_HOME_DOMAIN,
        CHALLENGE_TIMEOUT_SECS,
        config.STELLAR_NETWORK_PASSPHRASE,
        config.AUTH_HOME_DOMAIN,
      );
    },

    /** Return the account that signed the challenge, or throw if it does not verify. */
    verify(transaction: string): string {
      const { clientAccountID } = WebAuth.readChallengeTx(
        transaction,
        serverAccount,
        config.STELLAR_NETWORK_PASSPHRASE,
        config.AUTH_HOME_DOMAIN,
        config.AUTH_HOME_DOMAIN,
      );
      WebAuth.verifyChallengeTxSigners(
        transaction,
        serverAccount,
        config.STELLAR_NETWORK_PASSPHRASE,
        [clientAccountID],
        config.AUTH_HOME_DOMAIN,
        config.AUTH_HOME_DOMAIN,
      );
      return clientAccountID;
    },
  };
}
