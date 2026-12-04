// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

/// @title ISupporterNFT
/// @notice Ce are nevoie o campanie să știe despre NFT: cum mint-ează unul pentru un donator.
interface ISupporterNFT {
    /// @notice Mint-ează un NFT Supporter pentru `to` și întoarce ID-ul lui.
    function mint(address to) external returns (uint256 tokenId);
}
