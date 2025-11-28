import { parseAbi } from "viem";

export const mockVaultAbi = parseAbi([
  "function deposit(uint256 amount, address tokenAddress) external",
  "function getVaultBalance(address user, address tokenAddress) view returns (uint256)",
  "event Deposit(address indexed user, address indexed token, uint256 amount, uint256 vaultShares)",
]);
