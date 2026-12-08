// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

/// @title AggregatorV3Interface
/// @notice The part of the Chainlink Data Feeds interface used here (price feeds such as ETH/USD).
interface AggregatorV3Interface {
    /// @notice Number of decimals of the answer (8 for USD pairs).
    function decimals() external view returns (uint8);

    /// @notice Latest price: `answer` with `decimals()` decimals, updated at `updatedAt`.
    function latestRoundData()
        external
        view
        returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound);
}
