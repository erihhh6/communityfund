// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Campaign} from "./Campaign.sol";
import {SupporterNFT} from "./SupporterNFT.sol";
import {ICampaignFactory} from "./interfaces/ICampaignFactory.sol";

/// @title CampaignFactory
/// @notice Creează campanii (Factory pattern) și ține evidența lor. Deploy-ează la creare
///         contractul SupporterNFT, comun tuturor campaniilor.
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

    /// @notice Lansează o campanie nouă, cu `msg.sender` drept creator.
    /// @param goal Ținta, în wei.
    /// @param duration Durata, în secunde, între MIN_DURATION și MAX_DURATION.
    /// @return Adresa noului contract Campaign.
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

        // „Apelul extern” de dinainte e `new Campaign`, codul nostru, fără callback-uri.
        // forge-lint: disable-next-line(reentrancy-events)
        emit CampaignCreated(campaign, msg.sender, goal, deadline);
        return campaign;
    }

    /// @notice Adresele tuturor campaniilor, în ordinea creării.
    function getCampaigns() external view returns (address[] memory) {
        return campaigns;
    }

    /// @notice Campaniile lansate de `creator`.
    function getCampaignsByCreator(address creator) external view returns (address[] memory) {
        return _campaignsByCreator[creator];
    }

    /// @notice Numărul total de campanii.
    function campaignCount() external view returns (uint256) {
        return campaigns.length;
    }
}
