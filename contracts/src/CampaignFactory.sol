// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Campaign} from "./Campaign.sol";
import {SupporterNFT} from "./SupporterNFT.sol";
import {ICampaignFactory} from "./interfaces/ICampaignFactory.sol";

/// @title CampaignFactory
/// @notice Creates campaigns (Factory pattern) and keeps track of them. On deployment it deploys
///         the SupporterNFT contract shared by all campaigns.
contract CampaignFactory is ICampaignFactory {
    uint256 public constant MIN_DURATION = 1 minutes;
    uint256 public constant MAX_DURATION = 90 days;

    SupporterNFT public immutable nft;
    /// @notice How long backers can vote on a milestone.
    uint256 public immutable votingPeriod;
    /// @notice How long the creator has to act on a milestone before the campaign is cancelled.
    uint256 public immutable milestoneTimeout;

    address[] public campaigns;
    mapping(address => bool) public isCampaign;
    mapping(address creator => address[]) private _campaignsByCreator;

    event CampaignCreated(address indexed campaign, address indexed creator, uint256 goal, uint256 deadline);

    error EmptyTitle();
    error InvalidGoal();
    error InvalidDuration(uint256 duration);
    error InvalidPeriod();

    /// @param votingPeriod_ Voting window for each milestone, in seconds (short on anvil, days on a real network).
    /// @param milestoneTimeout_ Time the creator has to act on a milestone, in seconds.
    constructor(uint256 votingPeriod_, uint256 milestoneTimeout_) {
        if (votingPeriod_ == 0 || milestoneTimeout_ == 0) revert InvalidPeriod();
        votingPeriod = votingPeriod_;
        milestoneTimeout = milestoneTimeout_;
        nft = new SupporterNFT();
    }

    /// @notice Launch a new campaign with `msg.sender` as the creator.
    /// @param goal Goal, in wei.
    /// @param duration Funding duration, in seconds, between MIN_DURATION and MAX_DURATION.
    /// @param milestones 1 to 5 milestones; their shares, in basis points, must add up to 10 000.
    /// @return Address of the new Campaign contract.
    function createCampaign(
        string calldata title,
        string calldata description,
        string calldata imageURI,
        uint256 goal,
        uint256 duration,
        Campaign.MilestoneInput[] calldata milestones
    ) external returns (address) {
        if (bytes(title).length == 0) revert EmptyTitle();
        if (goal == 0) revert InvalidGoal();
        if (duration < MIN_DURATION || duration > MAX_DURATION) revert InvalidDuration(duration);

        Campaign.Config memory cfg = Campaign.Config({
            creator: msg.sender,
            nft: nft,
            title: title,
            description: description,
            imageURI: imageURI,
            goal: goal,
            deadline: block.timestamp + duration,
            votingPeriod: votingPeriod,
            milestoneTimeout: milestoneTimeout
        });
        address campaign = address(new Campaign(cfg, milestones));

        campaigns.push(campaign);
        isCampaign[campaign] = true;
        _campaignsByCreator[msg.sender].push(campaign);

        // The only earlier "external call" is `new Campaign`, our own code, with no callbacks.
        // forge-lint: disable-next-line(reentrancy-events)
        emit CampaignCreated(campaign, msg.sender, goal, cfg.deadline);
        return campaign;
    }

    /// @notice Addresses of all campaigns, in creation order.
    function getCampaigns() external view returns (address[] memory) {
        return campaigns;
    }

    /// @notice Campaigns launched by `creator`.
    function getCampaignsByCreator(address creator) external view returns (address[] memory) {
        return _campaignsByCreator[creator];
    }

    /// @notice Total number of campaigns.
    function campaignCount() external view returns (uint256) {
        return campaigns.length;
    }
}
