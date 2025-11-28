import { SiweMessage } from "siwe";

export async function verifySiweMessage(params: {
  message: string;
  signature: string;
  nonce: string;
}) {
  const msg = new SiweMessage(params.message);
  const result = await msg.verify({ signature: params.signature, nonce: params.nonce });
  return {
    address: result.data.address,
    chainId: result.data.chainId,
    issuedAt: result.data.issuedAt,
  };
}
