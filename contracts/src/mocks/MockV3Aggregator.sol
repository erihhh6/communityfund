// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {AggregatorV3Interface} from "../interfaces/AggregatorV3Interface.sol";

/// @title MockV3Aggregator
/// @notice Stand-in for a Chainlink price feed on the local chain (anvil) and in tests.
/// @dev While `updatedAt` is 0 the feed reports `block.timestamp`, so the price never goes stale on
///      anvil, where time keeps moving. Tests set an explicit `updatedAt` to simulate a stale feed.
contract MockV3Aggregator is AggregatorV3Interface {
    uint8 public immutable override decimals;
    int256 public answer;
    uint256 public updatedAt;
    uint80 public roundId;

    constructor(uint8 decimals_, int256 initialAnswer) {
        decimals = decimals_;
        answer = initialAnswer;
        roundId = 1;
    }

    /// @notice Set a new price that always looks fresh.
    function updateAnswer(int256 newAnswer) external {
        updateRoundData(newAnswer, 0);
    }

    /// @notice Set a new price and the time it was last updated (0 = always the current block).
    function updateRoundData(int256 newAnswer, uint256 newUpdatedAt) public {
        answer = newAnswer;
        updatedAt = newUpdatedAt;
        roundId++;
    }

    /// @inheritdoc AggregatorV3Interface
    function latestRoundData() external view override returns (uint80, int256, uint256, uint256, uint80) {
        uint256 ts = updatedAt == 0 ? block.timestamp : updatedAt;
        return (roundId, answer, ts, ts, roundId);
    }
}
