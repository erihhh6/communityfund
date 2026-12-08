// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

/// @title ISupporterNFT
/// @notice What a campaign needs to know about the NFT: how to mint one for a backer.
interface ISupporterNFT {
    /// @notice Mints a Supporter NFT to `to` and returns its ID.
    function mint(address to) external returns (uint256 tokenId);
}
