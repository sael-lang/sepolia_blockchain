import {
  Address,
  Hex,
  PublicClient,
  Transport,
  WalletClient,
  createPublicClient,
  createWalletClient,
  defineChain,
  formatUnits,
  http,
  parseUnits,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { erc20Abi } from "./erc20Abi";
import { AppConfig } from "../config";

export type BlockchainClients = {
  chain: ReturnType<typeof defineChain>;
  publicClient: PublicClient<Transport>;
  walletClient?: WalletClient<
    Transport,
    ReturnType<typeof defineChain>,
    PrivateKeyAccount
  >;
};

export function createBlockchainClients(config: AppConfig): BlockchainClients {
  const chain = defineChain({
    id: config.CHAIN_ID,
    name: `chain-${config.CHAIN_ID}`,
    nativeCurrency: { name: "Native", symbol: "ETH", decimals: 18 },
    rpcUrls: {
      default: { http: [config.RPC_URL] },
      public: { http: [config.RPC_URL] },
    },
  });

  const transport = http(config.RPC_URL);
  const publicClient = createPublicClient({ chain, transport });

  let walletClient:
    | WalletClient<Transport, typeof chain, PrivateKeyAccount>
    | undefined;
  if (config.RELAYER_PRIVATE_KEY) {
    const trimmed = config.RELAYER_PRIVATE_KEY.trim();
    const privKey = (trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`) as Hex;
    walletClient = createWalletClient({
      account: privateKeyToAccount(privKey),
      chain,
      transport,
    });
  }

  return { chain, publicClient, walletClient };
}

export async function getTokenBalance(
  client: PublicClient,
  token: Address,
  owner: Address
) {
  try {
    const [rawBalance, decimalsRaw, symbolRaw] = (await client.multicall({
      allowFailure: false,
      contracts: [
        {
          address: token,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [owner],
        },
        { address: token, abi: erc20Abi, functionName: "decimals" },
        { address: token, abi: erc20Abi, functionName: "symbol" },
      ],
    })) as [bigint, number, string];

    const decimals = Number(decimalsRaw);
    const symbol = String(symbolRaw);

    return {
      token,
      symbol,
      decimals,
      value: rawBalance,
      formatted: formatUnits(rawBalance, decimals),
    };
  } catch (err) {
    // Fallback for chains without multicall support.

    const rawBalance = (await client.readContract({
      address: token,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [owner],
    })) as bigint;
    console.log(rawBalance);
    const decimals = Number(
      await client.readContract({
        address: token,
        abi: erc20Abi,
        functionName: "decimals",
      })
    );
    const symbol = String(
      await client.readContract({
        address: token,
        abi: erc20Abi,
        functionName: "symbol",
      })
    );

    return {
      token,
      symbol,
      decimals,
      value: rawBalance,
      formatted: formatUnits(rawBalance, decimals),
    };
  }
}

export async function sendErc20Transfer(
  wallet: WalletClient<
    Transport,
    ReturnType<typeof defineChain>,
    PrivateKeyAccount
  >,
  chain: ReturnType<typeof defineChain>,
  params: { token: Address; to: Address; amount: string; decimals: number }
): Promise<Hex> {
  const account = wallet.account;
  if (!account) {
    throw new Error("Wallet client missing account");
  }

  const value = parseUnits(params.amount, params.decimals);
  const gas = await wallet.estimateContractGas({
    account,
    address: params.token,
    abi: erc20Abi,
    functionName: "transfer",
    args: [params.to, value],
    chain,
  });

  const hash = await wallet.writeContract({
    account,
    address: params.token,
    abi: erc20Abi,
    functionName: "transfer",
    args: [params.to, value],
    chain,
    gas,
  });

  return hash;
}

export async function waitForTx(publicClient: PublicClient, hash: Hex) {
  return publicClient.waitForTransactionReceipt({ hash });
}
