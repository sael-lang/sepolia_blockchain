import { Address, Hex } from "viem";

export type DepositJob = {
  txHash: Hex;
  expectedTo: Address;
  confirmations?: number;
};

export type WithdrawalJob = {
  id: string;
  to: Address;
  token: Address;
  amount: string;
  decimals: number;
  reason?: string;
};

export type RebalanceJob = {
  from?: Address;
  to: Address;
  token: Address;
  amount: string;
  decimals: number;
  reason?: string;
};
