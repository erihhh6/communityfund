// SPDX-License-Identifier: MIT
pragma solidity ^0.8.31;

import {Test} from "forge-std/Test.sol";
import {Campaign} from "../src/Campaign.sol";
import {CampaignFactory} from "../src/CampaignFactory.sol";
import {SupporterNFT} from "../src/SupporterNFT.sol";

contract CampaignFactoryTest is Test {
    CampaignFactory internal factory;
    address internal creator = makeAddr("creator");

    uint256 internal constant VOTING = 2 days;
    uint256 internal constant TIMEOUT = 10 days;

    function setUp() public {
        factory = new CampaignFactory(VOTING, TIMEOUT);
    }

    function _milestones(uint16 first, uint16 second) internal pure returns (Campaign.MilestoneInput[] memory list) {
        list = new Campaign.MilestoneInput[](2);
        list[0] = Campaign.MilestoneInput("First", first);
        list[1] = Campaign.MilestoneInput("Second", second);
    }

    function _create(string memory title, uint256 goal, uint256 duration) internal returns (address) {
        vm.prank(creator);
        return factory.createCampaign(title, "Descriere", "ipfs://cid", goal, duration, _milestones(4000, 6000));
    }

    function _createWith(Campaign.MilestoneInput[] memory milestones) internal returns (address) {
        vm.prank(creator);
        return factory.createCampaign("Titlu", "", "", 1 ether, 1 days, milestones);
    }

    function test_Constructor_DeploysSupporterNFTAndStoresPeriods() public view {
        SupporterNFT nft = factory.nft();
        assertEq(nft.factory(), address(factory));
        assertEq(nft.name(), "CrowdFund Supporter");
        assertEq(nft.symbol(), "CFS");
        assertEq(factory.votingPeriod(), VOTING);
        assertEq(factory.milestoneTimeout(), TIMEOUT);
    }

    function test_RevertWhen_ConstructorGetsZeroPeriod() public {
        vm.expectRevert(CampaignFactory.InvalidPeriod.selector);
        new CampaignFactory(0, TIMEOUT);
        vm.expectRevert(CampaignFactory.InvalidPeriod.selector);
        new CampaignFactory(VOTING, 0);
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
        assertEq(c.votingPeriod(), VOTING);
        assertEq(c.milestoneTimeout(), TIMEOUT);
        assertEq(c.milestoneCount(), 2);
        assertEq(c.getMilestones()[0].title, "First");
        assertEq(c.getMilestones()[1].bps, 6000);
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

    // ------------------------------------------------------------------ milestone validation

    function test_RevertWhen_NoMilestones() public {
        vm.expectRevert(Campaign.InvalidMilestones.selector);
        _createWith(new Campaign.MilestoneInput[](0));
    }

    function test_RevertWhen_TooManyMilestones() public {
        Campaign.MilestoneInput[] memory list = new Campaign.MilestoneInput[](6);
        for (uint256 i = 0; i < 6; i++) {
            list[i] = Campaign.MilestoneInput("M", i == 0 ? 5000 : 1000);
        }
        vm.expectRevert(Campaign.InvalidMilestones.selector);
        _createWith(list);
    }

    function test_RevertWhen_SharesDoNotAddUpTo100Percent() public {
        vm.expectRevert(Campaign.InvalidMilestones.selector);
        _createWith(_milestones(4000, 5999));
        vm.expectRevert(Campaign.InvalidMilestones.selector);
        _createWith(_milestones(4000, 6001));
    }

    function test_RevertWhen_MilestoneHasZeroShare() public {
        vm.expectRevert(Campaign.InvalidMilestones.selector);
        _createWith(_milestones(0, 10_000));
    }

    function test_RevertWhen_MilestoneHasEmptyTitle() public {
        Campaign.MilestoneInput[] memory list = _milestones(4000, 6000);
        list[1].title = "";
        vm.expectRevert(Campaign.InvalidMilestones.selector);
        _createWith(list);
    }

    function test_AcceptsFiveMilestones() public {
        Campaign.MilestoneInput[] memory list = new Campaign.MilestoneInput[](5);
        for (uint256 i = 0; i < 5; i++) {
            list[i] = Campaign.MilestoneInput("M", 2000);
        }
        assertEq(Campaign(payable(_createWith(list))).milestoneCount(), 5);
    }

    // ------------------------------------------------------------------ views

    function test_GetCampaignsByCreator() public {
        address first = _create("A", 1 ether, 1 days);
        address second = _create("B", 1 ether, 1 days);
        address other = makeAddr("other");
        vm.prank(other);
        address third = factory.createCampaign("C", "", "", 1 ether, 1 days, _milestones(5000, 5000));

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
