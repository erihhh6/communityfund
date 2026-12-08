// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

/// @title CrowdfundMath
/// @notice Pure helpers used by campaigns: percentage raised and time left.
library CrowdfundMath {
    /// @notice What percentage `part` is of `whole`, rounded down.
    /// @dev Returns 0 if `whole == 0`. Can exceed 100 when a campaign raises more than its goal.
    function percent(uint256 part, uint256 whole) internal pure returns (uint256) {
        if (whole == 0) return 0;
        return (part * 100) / whole;
    }

    /// @notice Seconds left until `deadline`, or 0 if it has passed.
    function timeLeft(uint256 deadline, uint256 nowTs) internal pure returns (uint256) {
        return nowTs >= deadline ? 0 : deadline - nowTs;
    }
}
