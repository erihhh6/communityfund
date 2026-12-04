// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {Campaign} from "../src/Campaign.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";
import {SupporterNFT} from "../src/SupporterNFT.sol";

contract SupporterNFTTest is Test {
    CampaignFactory internal factory;
    SupporterNFT internal nft;
    address internal campaign;
    address internal alice = makeAddr("alice");

    function setUp() public {
        factory = new CampaignFactory();
        nft = factory.nft();
        campaign = factory.createCampaign("Titlu", "", "", 1 ether, 1 days);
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
        Campaign rogue = new Campaign(address(this), nft, "Rogue", "", "", 1 ether, block.timestamp + 1 days);
        vm.deal(alice, 1 ether);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SupporterNFT.NotCampaign.selector, address(rogue)));
        rogue.contribute{value: 1 ether}();
    }

    function test_SupportsERC721Interface() public view {
        assertTrue(nft.supportsInterface(0x80ac58cd));
    }
}
