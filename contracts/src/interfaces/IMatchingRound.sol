// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

/// @title IMatchingRound
/// @notice What a Campaign needs from the matching round it belongs to.
interface IMatchingRound {
    /// @notice Record a contribution to the calling campaign, for the quadratic matching formula.
    function recordContribution(address backer, uint256 amount) external;

    /// @notice Give back the unused matching of a cancelled campaign.
    function returnMatching() external payable;
}
