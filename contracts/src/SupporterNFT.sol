// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ICampaignFactory} from "./interfaces/ICampaignFactory.sol";
import {ISupporterNFT} from "./interfaces/ISupporterNFT.sol";

/// @title SupporterNFT
/// @notice NFT ERC-721 primit automat de fiecare donator la prima donație într-o campanie.
/// @dev Deploy-at de CampaignFactory în constructor. Doar campaniile create de factory pot mint-a.
contract SupporterNFT is ERC721, ISupporterNFT {
    /// @notice Factory-ul care a creat acest contract și care știe ce campanii sunt legitime.
    address public immutable factory;

    uint256 private _nextTokenId;

    /// @notice Campania la care a donat deținătorul fiecărui token.
    mapping(uint256 tokenId => address campaign) public campaignOf;

    error NotCampaign(address caller);

    modifier onlyCampaign() {
        if (!ICampaignFactory(factory).isCampaign(msg.sender)) revert NotCampaign(msg.sender);
        _;
    }

    constructor() ERC721("CrowdFund Supporter", "CFS") {
        factory = msg.sender;
    }

    /// @notice Mint-ează un NFT pentru `to`, legat de campania care apelează.
    /// @dev `_mint`, nu `_safeMint`: fără callback către donator în mijlocul donației,
    ///      iar donațiile venite din contracte fără `onERC721Received` nu sunt respinse.
    function mint(address to) external onlyCampaign returns (uint256 tokenId) {
        tokenId = ++_nextTokenId;
        campaignOf[tokenId] = msg.sender;
        // forge-lint: disable-next-line(unsafe-oz-erc721-mint)
        _mint(to, tokenId);
    }
}
