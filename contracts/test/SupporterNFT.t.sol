// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {Campaign} from "../src/Campaign.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";
import {SupporterNFT} from "../src/SupporterNFT.sol";
import {MockV3Aggregator} from "../src/mocks/MockV3Aggregator.sol";
import {IMatchingRound} from "../src/interfaces/IMatchingRound.sol";

contract SupporterNFTTest is Test {
    CampaignFactory internal factory;
    SupporterNFT internal nft;
    address internal campaign;
    address internal alice = makeAddr("alice");

    function setUp() public {
        factory = new CampaignFactory(1 days, 1 days, new MockV3Aggregator(8, 3000e8), 1 hours);
        nft = factory.nft();
        campaign = factory.createCampaign("Titlu", "", "", 1 ether, 1 days, _oneMilestone());
    }

    function _oneMilestone() internal pure returns (Campaign.MilestoneInput[] memory list) {
        list = new Campaign.MilestoneInput[](1);
        list[0] = Campaign.MilestoneInput("Everything", 10_000);
    }

    function test_RevertWhen_MintFromNonCampaign() public {
        vm.expectRevert(abi.encodeWithSelector(SupporterNFT.NotCampaign.selector, address(this)));
        nft.mint(alice);
    }

    function test_RevertWhen_MintFromFactory() public {
        vm.prank(address(factory));
        vm.expectRevert(abi.encodeWithSelector(SupporterNFT.NotCampaign.selector, address(factory)));
        nft.mint(alice);
    }

    function test_MintFromCampaign() public {
        vm.prank(campaign);
        uint256 tokenId = nft.mint(alice);

        assertEq(tokenId, 1);
        assertEq(nft.ownerOf(1), alice);
        assertEq(nft.balanceOf(alice), 1);
        assertEq(nft.campaignOf(1), campaign);
    }

    function test_Mint_TokenIdsIncrement() public {
        vm.startPrank(campaign);
        assertEq(nft.mint(alice), 1);
        assertEq(nft.mint(alice), 2);
        vm.stopPrank();
        assertEq(nft.balanceOf(alice), 2);
    }

    function test_RevertWhen_CampaignOutsideFactoryMints() public {
        Campaign.Config memory cfg = Campaign.Config({
            creator: address(this),
            nft: nft,
            title: "Rogue",
            description: "",
            imageURI: "",
            goal: 1 ether,
            goalUsd: 0,
            deadline: block.timestamp + 1 days,
            votingPeriod: 1 days,
            milestoneTimeout: 1 days,
            round: IMatchingRound(address(0))
        });
        Campaign rogue = new Campaign(cfg, _oneMilestone());
        vm.deal(alice, 1 ether);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SupporterNFT.NotCampaign.selector, address(rogue)));
        rogue.contribute{value: 1 ether}();
    }

    function test_SupportsERC721Interface() public view {
        assertTrue(nft.supportsInterface(0x80ac58cd));
    }
}
