// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Campaign} from "./Campaign.sol";
import {MatchingRound} from "./MatchingRound.sol";
import {SupporterNFT} from "./SupporterNFT.sol";
import {ICampaignFactory} from "./interfaces/ICampaignFactory.sol";
import {AggregatorV3Interface} from "./interfaces/AggregatorV3Interface.sol";
import {CrowdfundMath} from "./libraries/CrowdfundMath.sol";

/// @title CampaignFactory
/// @notice Creates campaigns (Factory pattern) and keeps track of them. On deployment it deploys
///         the SupporterNFT contract shared by all campaigns. Goals can be given in ETH or in USD;
///         USD goals are converted with a Chainlink ETH/USD price feed (oracle). The owner can start
///         quadratic funding rounds; campaigns created while a round is open take part in it.
contract CampaignFactory is ICampaignFactory, Ownable {
    uint256 public constant MIN_DURATION = 1 minutes;
    uint256 public constant MAX_DURATION = 90 days;

    SupporterNFT public immutable nft;
    /// @notice How long backers can vote on a milestone.
    uint256 public immutable votingPeriod;
    /// @notice How long the creator has to act on a milestone before the campaign is cancelled.
    uint256 public immutable milestoneTimeout;
    /// @notice Chainlink ETH/USD price feed.
    AggregatorV3Interface public immutable priceFeed;
    /// @notice A price older than this (in seconds) is rejected as stale.
    uint256 public immutable maxPriceAge;

    address[] public campaigns;
    mapping(address => bool) public isCampaign;
    mapping(address creator => address[]) private _campaignsByCreator;

    /// @notice The latest matching round (it may have ended); address(0) before the first one.
    MatchingRound public currentRound;
    address[] private _rounds;

    event CampaignCreated(address indexed campaign, address indexed creator, uint256 goal, uint256 deadline);
    event RoundStarted(address indexed round, uint256 endTime, uint256 claimDeadline);

    error EmptyTitle();
    error InvalidGoal();
    error InvalidDuration(uint256 duration);
    error InvalidPeriod();
    error InvalidPriceFeed();
    error InvalidPrice(int256 answer);
    error StalePrice(uint256 updatedAt);
    error RoundStillOpen();

    /// @param votingPeriod_ Voting window for each milestone, in seconds (short on anvil, days on a real network).
    /// @param milestoneTimeout_ Time the creator has to act on a milestone, in seconds.
    /// @param priceFeed_ Chainlink ETH/USD feed (a MockV3Aggregator on anvil).
    /// @param maxPriceAge_ Maximum age of a price, in seconds; set from the feed's heartbeat.
    constructor(
        uint256 votingPeriod_,
        uint256 milestoneTimeout_,
        AggregatorV3Interface priceFeed_,
        uint256 maxPriceAge_
    ) Ownable(msg.sender) {
        if (votingPeriod_ == 0 || milestoneTimeout_ == 0 || maxPriceAge_ == 0) revert InvalidPeriod();
        if (address(priceFeed_) == address(0)) revert InvalidPriceFeed();
        votingPeriod = votingPeriod_;
        milestoneTimeout = milestoneTimeout_;
        priceFeed = priceFeed_;
        maxPriceAge = maxPriceAge_;
        nft = new SupporterNFT();
    }

    /// @notice Launch a new campaign with `msg.sender` as the creator and a goal in ETH.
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
        return _create(title, description, imageURI, goal, 0, duration, milestones);
    }

    /// @notice Launch a new campaign with a goal in USD. The goal is converted to wei once, now, at
    ///         the current Chainlink price; from then on the campaign works in ETH only.
    /// @param goalUsd Goal, in USD cents (e.g. 150000 = 1 500 USD).
    /// @return Address of the new Campaign contract.
    function createCampaignUsd(
        string calldata title,
        string calldata description,
        string calldata imageURI,
        uint256 goalUsd,
        uint256 duration,
        Campaign.MilestoneInput[] calldata milestones
    ) external returns (address) {
        if (goalUsd == 0) revert InvalidGoal();
        (uint256 price, uint8 decimals) = latestPrice();
        uint256 goal = CrowdfundMath.usdToWei(goalUsd, price, decimals);
        return _create(title, description, imageURI, goal, goalUsd, duration, milestones);
    }

    /// @notice Start a quadratic funding round. Campaigns created while it is open take part in it.
    ///         Only one round can be open at a time.
    /// @param duration How long the round accepts contributions and sponsorships, in seconds.
    /// @param claimPeriod How long, after the round ends, campaigns have to claim their matching.
    /// @return Address of the new MatchingRound contract.
    function startRound(uint256 duration, uint256 claimPeriod) external onlyOwner returns (address) {
        if (address(currentRound) != address(0) && currentRound.isOpen()) revert RoundStillOpen();
        if (duration < MIN_DURATION || duration > MAX_DURATION) revert InvalidDuration(duration);
        if (claimPeriod == 0) revert InvalidPeriod();

        MatchingRound round = new MatchingRound(owner(), duration, claimPeriod);
        currentRound = round;
        _rounds.push(address(round));
        // The only earlier "external call" is `new MatchingRound`, our own code, with no callbacks.
        // forge-lint: disable-next-line(reentrancy-events)
        emit RoundStarted(address(round), block.timestamp + duration, block.timestamp + duration + claimPeriod);
        return address(round);
    }

    /// @notice All matching rounds, oldest first.
    function getRounds() external view returns (address[] memory) {
        return _rounds;
    }

    /// @notice Current ETH/USD price from Chainlink, checked for validity and freshness.
    /// @return price USD per ETH, with `decimals` decimals.
    /// @return decimals Decimals of `price` (8 for ETH/USD).
    function latestPrice() public view returns (uint256 price, uint8 decimals) {
        // Only the price and its timestamp matter; the round ids are deprecated in Chainlink feeds.
        // forge-lint: disable-next-line(unused-return)
        (, int256 answer,, uint256 updatedAt,) = priceFeed.latestRoundData();
        if (answer <= 0) revert InvalidPrice(answer);
        // The feed's own timestamp; a few seconds of miner drift do not matter against an age of hours.
        // forge-lint: disable-next-line(block-timestamp)
        if (updatedAt == 0 || block.timestamp > updatedAt + maxPriceAge) revert StalePrice(updatedAt);
        // forge-lint: disable-next-line(unsafe-typecast)
        price = uint256(answer); // answer > 0 was checked above
        decimals = priceFeed.decimals();
    }

    /// @notice Value of `weiAmount` in USD cents, at the current Chainlink price. For display.
    function ethToUsd(uint256 weiAmount) external view returns (uint256) {
        (uint256 price, uint8 decimals) = latestPrice();
        return CrowdfundMath.weiToUsd(weiAmount, price, decimals);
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

    /// @dev Shared by `createCampaign` and `createCampaignUsd`. `goalUsd` is 0 for ETH goals.
    function _create(
        string calldata title,
        string calldata description,
        string calldata imageURI,
        uint256 goal,
        uint256 goalUsd,
        uint256 duration,
        Campaign.MilestoneInput[] calldata milestones
    ) internal returns (address) {
        if (bytes(title).length == 0) revert EmptyTitle();
        if (goal == 0) revert InvalidGoal();
        if (duration < MIN_DURATION || duration > MAX_DURATION) revert InvalidDuration(duration);

        MatchingRound round = currentRound;
        if (address(round) != address(0) && !round.isOpen()) round = MatchingRound(address(0));

        Campaign.Config memory cfg = Campaign.Config({
            creator: msg.sender,
            nft: nft,
            title: title,
            description: description,
            imageURI: imageURI,
            goal: goal,
            goalUsd: goalUsd,
            deadline: block.timestamp + duration,
            votingPeriod: votingPeriod,
            milestoneTimeout: milestoneTimeout,
            round: round
        });
        address campaign = address(new Campaign(cfg, milestones));

        campaigns.push(campaign);
        isCampaign[campaign] = true;
        _campaignsByCreator[msg.sender].push(campaign);

        // The earlier external calls are `new Campaign` (our own code, no callbacks), views on our
        // own round and, for USD goals, a view call to the price feed.
        // forge-lint: disable-next-line(reentrancy-events)
        emit CampaignCreated(campaign, msg.sender, goal, cfg.deadline);
        if (address(round) != address(0)) round.register(campaign);
        return campaign;
    }
}
