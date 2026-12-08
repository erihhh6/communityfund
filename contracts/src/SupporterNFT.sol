// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ICampaignFactory} from "./interfaces/ICampaignFactory.sol";
import {ISupporterNFT} from "./interfaces/ISupporterNFT.sol";

/// @title SupporterNFT
/// @notice ERC-721 NFT minted automatically to each backer on their first contribution to a campaign.
/// @dev Deployed by CampaignFactory in its constructor. Only campaigns created by the factory can mint.
contract SupporterNFT is ERC721, ISupporterNFT {
    /// @notice The factory that created this contract and knows which campaigns are legitimate.
    address public immutable factory;

    uint256 private _nextTokenId;

    /// @notice The campaign the holder of each token contributed to.
    mapping(uint256 tokenId => address campaign) public campaignOf;

    error NotCampaign(address caller);

    modifier onlyCampaign() {
        if (!ICampaignFactory(factory).isCampaign(msg.sender)) revert NotCampaign(msg.sender);
        _;
    }

    constructor() ERC721("CrowdFund Supporter", "CFS") {
        factory = msg.sender;
    }

    /// @notice Mints an NFT to `to`, linked to the calling campaign.
    /// @dev `_mint`, not `_safeMint`: no callback to the backer in the middle of a contribution,
    ///      and contributions from contracts without `onERC721Received` are not rejected.
    function mint(address to) external onlyCampaign returns (uint256 tokenId) {
        tokenId = ++_nextTokenId;
        campaignOf[tokenId] = msg.sender;
        // forge-lint: disable-next-line(unsafe-oz-erc721-mint)
        _mint(to, tokenId);
    }
}
