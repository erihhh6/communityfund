// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

/// @title ICampaignFactory
/// @notice What SupporterNFT needs to know about the factory: whether an address is a legitimate campaign.
interface ICampaignFactory {
    /// @notice True if `campaign` was created by this factory.
    function isCampaign(address campaign) external view returns (bool);
}
