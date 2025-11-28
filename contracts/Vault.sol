// contracts/Vault.sol
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract Vault {
    event Deposit(address indexed user, address indexed token, uint256 amount, uint256 vaultShares);

    // naive 1:1 “shares” for demo; replace with real accounting as needed
    mapping(address => mapping(address => uint256)) public balances;

    function deposit(uint256 amount, address tokenAddress) external {
        require(amount > 0, "amount=0");
        IERC20 token = IERC20(tokenAddress);
        // user must approve this vault first
        require(token.transferFrom(msg.sender, address(this), amount), "transferFrom failed");
        balances[msg.sender][tokenAddress] += amount;
        emit Deposit(msg.sender, tokenAddress, amount, amount);
    }
}
