// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

/// @title ICampaignFactory
/// @notice Ce are nevoie SupporterNFT să știe despre factory: dacă o adresă e o campanie legitimă.
interface ICampaignFactory {
    /// @notice True dacă `campaign` a fost creată de acest factory.
    function isCampaign(address campaign) external view returns (bool);
}
