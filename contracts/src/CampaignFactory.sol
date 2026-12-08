// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Campaign} from "./Campaign.sol";
import {SupporterNFT} from "./SupporterNFT.sol";
import {ICampaignFactory} from "./interfaces/ICampaignFactory.sol";

/// @title CampaignFactory
/// @notice Creates campaigns (Factory pattern) and keeps track of them. On deployment it deploys
///         the SupporterNFT contract, shared by all campaigns.
contract CampaignFactory is ICampaignFactory {
    uint256 public constant MIN_DURATION = 1 minutes;
    uint256 public constant MAX_DURATION = 90 days;

    SupporterNFT public immutable nft;

    address[] public campaigns;
    mapping(address => bool) public isCampaign;
    mapping(address creator => address[]) private _campaignsByCreator;

    event CampaignCreated(address indexed campaign, address indexed creator, uint256 goal, uint256 deadline);

    error EmptyTitle();
    error InvalidGoal();
    error InvalidDuration(uint256 duration);

    constructor() {
        nft = new SupporterNFT();
    }

    /// @notice Launches a new campaign with `msg.sender` as the creator.
    /// @param goal The funding goal, in wei.
    /// @param duration The duration, in seconds, between MIN_DURATION and MAX_DURATION.
    /// @return The address of the new Campaign contract.
    function createCampaign(
        string calldata title,
        string calldata description,
        string calldata imageURI,
        uint256 goal,
        uint256 duration
    ) external returns (address) {
        if (bytes(title).length == 0) revert EmptyTitle();
        if (goal == 0) revert InvalidGoal();
        if (duration < MIN_DURATION || duration > MAX_DURATION) revert InvalidDuration(duration);

        uint256 deadline = block.timestamp + duration;
        address campaign = address(new Campaign(msg.sender, nft, title, description, imageURI, goal, deadline));

        campaigns.push(campaign);
        isCampaign[campaign] = true;
        _campaignsByCreator[msg.sender].push(campaign);

        // The preceding "external call" is `new Campaign`: our own code, with no callbacks.
        // forge-lint: disable-next-line(reentrancy-events)
        emit CampaignCreated(campaign, msg.sender, goal, deadline);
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
