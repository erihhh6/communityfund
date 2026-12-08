// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ISupporterNFT} from "./interfaces/ISupporterNFT.sol";
import {CrowdfundMath} from "./libraries/CrowdfundMath.sol";

/// @title Campaign
/// @notice A crowdfunding campaign. Accepts contributions until the deadline. If the goal is met,
///         the creator withdraws the funds; otherwise, each backer claims their own refund
///         (withdrawal pattern).
contract Campaign is ReentrancyGuard {
    enum State {
        Active,
        Successful,
        Failed
    }

    struct Summary {
        address creator;
        string title;
        string description;
        string imageURI;
        uint256 goal;
        uint256 raised;
        uint256 deadline;
        uint256 backersCount;
        bool withdrawn;
        State state;
    }

    address public immutable creator;
    address public immutable factory;
    ISupporterNFT public immutable nft;
    uint256 public immutable goal;
    uint256 public immutable deadline;

    string public title;
    string public description;
    string public imageURI;

    uint256 public raised;
    uint256 public backersCount;
    bool public withdrawn;

    mapping(address => uint256) public contributions;

    event Contributed(address indexed backer, uint256 amount, uint256 totalRaised);
    event Withdrawn(address indexed creator, uint256 amount);
    event Refunded(address indexed backer, uint256 amount);

    error NotCreator();
    error WrongState(State expected, State actual);
    error ZeroAmount();
    error GoalNotReached();
    error AlreadyWithdrawn();
    error NothingToRefund();
    error TransferFailed();

    modifier onlyCreator() {
        if (msg.sender != creator) revert NotCreator();
        _;
    }

    modifier inState(State expected) {
        State actual = state();
        if (actual != expected) revert WrongState(expected, actual);
        _;
    }

    /// @dev Called by CampaignFactory, which validates the parameters. `factory` is set to `msg.sender`.
    ///      `creator_` is the factory's `msg.sender`, so it cannot be the zero address.
    // forge-lint: disable-next-item(missing-zero-check)
    constructor(
        address creator_,
        ISupporterNFT nft_,
        string memory title_,
        string memory description_,
        string memory imageURI_,
        uint256 goal_,
        uint256 deadline_
    ) {
        creator = creator_;
        factory = msg.sender;
        nft = nft_;
        title = title_;
        description = description_;
        imageURI = imageURI_;
        goal = goal_;
        deadline = deadline_;
    }

    /// @notice Contribute ETH to the campaign. Your first contribution mints you a Supporter NFT.
    function contribute() external payable inState(State.Active) {
        _contribute(msg.sender, msg.value);
    }

    /// @notice ETH sent directly to the campaign address counts as a contribution.
    receive() external payable inState(State.Active) {
        _contribute(msg.sender, msg.value);
    }

    /// @notice The creator withdraws all raised ETH. Allowed any time once the goal is met, only once.
    function withdraw() external nonReentrant onlyCreator {
        if (withdrawn) revert AlreadyWithdrawn();
        if (raised < goal) revert GoalNotReached();

        withdrawn = true;
        uint256 amount = address(this).balance;
        emit Withdrawn(creator, amount);

        _send(creator, amount);
    }

    /// @notice If the campaign failed, the backer gets their full contribution back.
    function refund() external nonReentrant inState(State.Failed) {
        uint256 amount = contributions[msg.sender];
        if (amount == 0) revert NothingToRefund();

        contributions[msg.sender] = 0;
        emit Refunded(msg.sender, amount);

        _send(msg.sender, amount);
    }

    /// @notice Current state, derived from time, amount raised and withdrawal.
    /// @dev A validator can shift `block.timestamp` by a few seconds; irrelevant with a 1-minute minimum duration.
    // forge-lint: disable-next-item(block-timestamp)
    function state() public view returns (State) {
        if (block.timestamp < deadline && !withdrawn) return State.Active;
        if (block.timestamp >= deadline && raised < goal) return State.Failed;
        return State.Successful;
    }

    /// @notice Percentage of the goal raised. Can exceed 100.
    function progressPercent() external view returns (uint256) {
        return CrowdfundMath.percent(raised, goal);
    }

    /// @notice Seconds left until the deadline, 0 once it has passed.
    function timeLeft() external view returns (uint256) {
        return CrowdfundMath.timeLeft(deadline, block.timestamp);
    }

    /// @notice All campaign data in a single call, for the frontend.
    function getSummary() external view returns (Summary memory) {
        return Summary({
            creator: creator,
            title: title,
            description: description,
            imageURI: imageURI,
            goal: goal,
            raised: raised,
            deadline: deadline,
            backersCount: backersCount,
            withdrawn: withdrawn,
            state: state()
        });
    }

    /// @dev Shared logic for `contribute` and `receive`.
    function _contribute(address backer, uint256 amount) internal {
        if (amount == 0) revert ZeroAmount();

        bool firstContribution = contributions[backer] == 0;
        contributions[backer] += amount;
        raised += amount;
        if (firstContribution) backersCount++;
        emit Contributed(backer, amount, raised);

        // The external call comes last (Checks-Effects-Interactions). The token ID is not needed here.
        // forge-lint: disable-next-line(unused-return)
        if (firstContribution) nft.mint(backer);
    }

    /// @dev The only place ETH leaves the contract. Uses `call`, not `transfer`/`send` (deprecated since 0.8.31).
    ///      The recipient is only the creator (`withdraw`) or a backer with a contribution (`refund`).
    function _send(address to, uint256 amount) private {
        // forge-lint: disable-next-line(arbitrary-send-eth)
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }
}
