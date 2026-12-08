// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @title CrowdfundMath
/// @notice Pure helpers: percentage raised, time left, milestone shares and USD/ETH conversion.
library CrowdfundMath {
    /// @notice 100% expressed in basis points.
    uint256 internal constant BPS = 10_000;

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

    /// @notice `bps` basis points of `amount`, rounded down.
    function share(uint256 amount, uint256 bps) internal pure returns (uint256) {
        return Math.mulDiv(amount, bps, BPS);
    }

    /// @notice Convert an amount in USD cents to wei, at `price` USD per ETH with `decimals` decimals.
    /// @dev wei = cents / 100 * 1e18 / (price / 10^decimals). Rounded up, so a USD goal is never
    ///      undershot by rounding. `price` must be positive (checked by the caller).
    function usdToWei(uint256 usdCents, uint256 price, uint8 decimals) internal pure returns (uint256) {
        return Math.mulDiv(usdCents, 10 ** (16 + uint256(decimals)), price, Math.Rounding.Ceil);
    }

    /// @notice Convert wei to USD cents, at `price` USD per ETH with `decimals` decimals. Rounded down.
    function weiToUsd(uint256 weiAmount, uint256 price, uint8 decimals) internal pure returns (uint256) {
        return Math.mulDiv(weiAmount, price, 10 ** (16 + uint256(decimals)));
    }

    /// @notice Quadratic funding score of a project: (Σ √c_i)² − Σ c_i, where c_i is the total given
    ///         by backer i. Many small backers score far higher than one large backer giving the same
    ///         total: a single backer always scores 0.
    /// @dev `sumSqrt` is built from floored square roots, so (Σ √c_i)² can come out slightly below
    ///      Σ c_i for a single backer; the result is then clamped to 0.
    function quadraticScore(uint256 sumSqrt, uint256 sumContrib) internal pure returns (uint256) {
        uint256 squared = sumSqrt * sumSqrt;
        return squared > sumContrib ? squared - sumContrib : 0;
    }
}
