// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {Campaign} from "../src/Campaign.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";
import {SupporterNFT} from "../src/SupporterNFT.sol";

contract CampaignFactoryTest is Test {
    CampaignFactory internal factory;
    address internal creator = makeAddr("creator");

    function setUp() public {
        factory = new CampaignFactory();
    }

    function _create(string memory title, uint256 goal, uint256 duration) internal returns (address) {
        vm.prank(creator);
        return factory.createCampaign(title, "Descriere", "ipfs://cid", goal, duration);
    }

    function test_Constructor_DeploysSupporterNFT() public view {
        SupporterNFT nft = factory.nft();
        assertEq(nft.factory(), address(factory));
        assertEq(nft.name(), "CrowdFund Supporter");
        assertEq(nft.symbol(), "CFS");
    }

    function test_CreateCampaign() public {
        address expected = vm.computeCreateAddress(address(factory), vm.getNonce(address(factory)));
        uint256 deadline = block.timestamp + 7 days;

        vm.expectEmit(true, true, false, true, address(factory));
        emit CampaignFactory.CampaignCreated(expected, creator, 5 ether, deadline);
        address addr = _create("Titlu", 5 ether, 7 days);

        assertEq(addr, expected);
        assertTrue(factory.isCampaign(addr));
        assertFalse(factory.isCampaign(makeAddr("random")));
        assertEq(factory.campaignCount(), 1);
        assertEq(factory.campaigns(0), addr);
        assertEq(factory.getCampaigns()[0], addr);

        Campaign c = Campaign(payable(addr));
        assertEq(c.creator(), creator);
        assertEq(c.factory(), address(factory));
        assertEq(address(c.nft()), address(factory.nft()));
        assertEq(c.title(), "Titlu");
        assertEq(c.description(), "Descriere");
        assertEq(c.imageURI(), "ipfs://cid");
        assertEq(c.goal(), 5 ether);
        assertEq(c.deadline(), deadline);
    }

    function test_RevertWhen_EmptyTitle() public {
        vm.expectRevert(CampaignFactory.EmptyTitle.selector);
        _create("", 1 ether, 1 days);
    }

    function test_RevertWhen_ZeroGoal() public {
        vm.expectRevert(CampaignFactory.InvalidGoal.selector);
        _create("Titlu", 0, 1 days);
    }

    function test_RevertWhen_DurationTooShort() public {
        uint256 duration = factory.MIN_DURATION() - 1;
        vm.expectRevert(abi.encodeWithSelector(CampaignFactory.InvalidDuration.selector, duration));
        _create("Titlu", 1 ether, duration);
    }

    function test_RevertWhen_DurationTooLong() public {
        uint256 duration = factory.MAX_DURATION() + 1;
        vm.expectRevert(abi.encodeWithSelector(CampaignFactory.InvalidDuration.selector, duration));
        _create("Titlu", 1 ether, duration);
    }

    function testFuzz_CreateCampaign_AcceptsValidDuration(uint256 duration) public {
        duration = bound(duration, factory.MIN_DURATION(), factory.MAX_DURATION());
        address addr = _create("Titlu", 1 ether, duration);
        assertEq(Campaign(payable(addr)).deadline(), block.timestamp + duration);
    }

    function test_GetCampaignsByCreator() public {
        address first = _create("A", 1 ether, 1 days);
        address second = _create("B", 1 ether, 1 days);
        address other = makeAddr("other");
        vm.prank(other);
        address third = factory.createCampaign("C", "", "", 1 ether, 1 days);

        address[] memory mine = factory.getCampaignsByCreator(creator);
        assertEq(mine.length, 2);
        assertEq(mine[0], first);
        assertEq(mine[1], second);

        address[] memory theirs = factory.getCampaignsByCreator(other);
        assertEq(theirs.length, 1);
        assertEq(theirs[0], third);

        assertEq(factory.getCampaignsByCreator(makeAddr("nobody")).length, 0);
        assertEq(factory.campaignCount(), 3);
    }
}
